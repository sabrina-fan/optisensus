import * as profiles from './support/qa-ica-generation-profiles.mts'
import { withVideoPrices } from './video-order-ic-fixture.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import type { GenerationInput } from '../src/canvas-assistant/generation-types.js'
import * as flow from './support/mp-005-generation-flow.mts'
import { loopback, videoLoopback } from './support/qa-ica-visual-loopback.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'

const { prepareVisual } = (await import(
  new URL('../dist/canvas-assistant/generation-visual.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/generation-visual.js')
const prompt = '  第一镜，风起。\n第二镜，雨停。  '
const key = 'ica-visual-synthetic-order'
const image = {
  authorization: { state: 'active', authorized: true, expiresAt: null },
  available: true,
  unavailableReason: null,
  displayName: '合成',
  provider: 'http',
  rateLimit: null,
  purpose: 'media.generate',
  profileKey: 'ica-image',
  modelId: 'synthetic-image',
  configVersion: 1,
  capabilities: ['generation.image', 'generation.max_count.2', 'generation.role.reference'],
  parameters: { prompt: { type: 'string', required: true } },
  generation: {
    kinds: ['image'],
    maxCount: 2,
    maxReferences: 2,
    referenceRoles: ['reference'],
    aspectRatios: ['1:1'],
    resolutions: [],
    workflows: [],
  },
} satisfies GenerationInput['profile']

function input(models: unknown): GenerationInput {
  return {
    req: {
      key,
      name: 'generate_image',
      options: {},
      services: models,
      scope: { userId: 'owner' },
      route: { projectId: 'project' },
      recovering: false,
    },
    models,
    kind: 'image',
    profile: image,
    args: { prompt, count: 2, sourceNodeIds: [], title: '仅供画布' },
    references: [],
  } as unknown as GenerationInput
}

test('IC-010 双图预检零送单，执行一次取得两个已归档版本', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const sim = fx.harness.simulator
  seedLProfile(sim, fx.ns, image)
  const { workspaceId, account } = fx.sc.group
  await configureTestModelBudget(fx.harness.base, account, {
    entitlementId: openingIdFor(fx.sc.group.namespace),
    workspaceId,
    workbench: 'ic',
    model: image.modelId,
    operation: image.purpose,
    terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
  })
  const stale = input(loopback(fx))
  stale.profile = { ...image, configVersion: 2 }
  await assert.rejects(prepareVisual(stale), /MODEL_CONFIG_CHANGED/u)
  const plan = await prepareVisual(input(loopback(fx)))
  sim.loseNextResponseAfterCommit()
  assert.equal(modelRequests(sim).length, 0)
  const result = await plan()
  assert.equal(result.status, 'succeeded')
  assert.equal(result.artifacts.length, 2)
  assert.equal(new Set(result.artifacts.map((a) => a.versionId)).size, 2)
  assert.equal(modelRequests(sim).length, 1)
  const order = modelSubmitBody(modelRequests(sim)[0]!)
  assert.equal(order.idempotencyKey, key)
  assert.ok(sim.requests.some((r) => r.method === 'GET' && r.path.includes('/lookup')))
  const summary = await fx.harness.request(
    '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/usage/summary',
    { cookie: account.cookie },
  )
  assert.equal(summary.status, 200)
  const { totals, reservations, ledgerEntries } = summary.body as {
    totals: { settledAmount: number; reservedAmount: number }
    reservations: { usageId: string }[]
    ledgerEntries: { kind: string }[]
  }
  assert.equal(totals.reservedAmount, 0)
  assert.equal(totals.settledAmount, 80)
  assert.deepEqual(
    reservations.map((r) => r.usageId),
    [result.usageId],
  )
  assert.equal(ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  assert.deepEqual(order.parameters, { prompt })
  assert.deepEqual(order.expectedModel, { modelId: 'synthetic-image', configVersion: 1 })
  await checkEdit(fx)
})

const reference = (id: string) => ({ role: 'reference' as const, assetId: id, versionId: 'version-' + id })
const invocation = {
  invocationId: 'task-1',
  usageId: 'usage-1',
  purpose: image.purpose,
  profileKey: image.profileKey,
  modelId: image.modelId,
  configVersion: 1,
  status: 'running',
  credentialAlias: 'internal',
}
const ready = { ...invocation, status: 'succeeded' }
const artifacts = [0, 1].map((index) => ({
  index,
  platformVersionId: 'pv-' + index,
  digest: 'a'.repeat(64),
  byteSize: 20,
  mediaType: 'image/png',
  width: 20,
  height: 20,
}))
const receipt = {
  invocation: ready,
  generation: { kind: 'image', artifacts },
  registered: artifacts.map((a) => ({
    index: a.index,
    assetId: 'asset-' + a.index,
    version: { versionId: a.platformVersionId, sha256: a.digest, byteSize: 20, contentType: 'image/png' },
  })),
}

test('IC-010 编辑按 B A 顺序锁定版本，运行后切换恢复只查原单并按两张收集', async () => {
  const sent: unknown[] = []
  const request = input({
    async preflightProjectGeneration() {
      return { status: 200 }
    },
    async generateProjectArtifacts(_: unknown, order: unknown) {
      sent.push(order)
      return { body: { invocation } }
    },
    async recoverOrder(_: unknown, project: boolean, lookup: unknown) {
      assert.equal(project, true)
      assert.deepEqual(lookup, {
        userId: 'owner',
        operation: 'media.generate',
        profileKey: 'ica-image',
        invocationId: null,
        idempotencyKey: key,
      })
      return ready
    },
    async collectGeneratedArtifacts(_: unknown, id: string, query: unknown) {
      assert.equal(id, 'task-1')
      assert.deepEqual(query, { kind: 'image', count: '2' })
      return { body: receipt }
    },
  })
  request.req.name = 'edit_image'
  request.references = [reference('b'), reference('a')]
  request.args.sourceNodeIds = ['b', 'a']
  const execute = await prepareVisual(request)
  assert.deepEqual(await execute(), {
    status: 'pending',
    taskId: 'task-1',
    usageId: 'usage-1',
    artifacts: [],
  })
  request.req.recovering = true
  const result = await execute()
  assert.equal(result.status, 'succeeded')
  assert.deepEqual(
    result.artifacts.map((a) => a.assetId),
    ['asset-0', 'asset-1'],
  )
  assert.deepEqual(sent, [
    {
      purpose: 'media.generate',
      profileKey: 'ica-image',
      expectedModel: { modelId: 'synthetic-image', configVersion: 1 },
      parameters: { prompt },
      idempotencyKey: key,
      kind: 'image',
      count: 2,
      references: [reference('b'), reference('a')],
    },
  ])
})

const video = {
  ...image,
  profileKey: 'ica-video',
  modelId: 'synthetic-video',
  capabilities: ['generation.video', 'generation.role.reference', 'generation.role.audio_reference'],
  generation: {
    ...image.generation,
    kinds: ['video'],
    aspectRatios: ['16:9'],
    resolutions: ['720p'],
    referenceRoles: ['reference', 'audio_reference'],
  },
  parameters: {
    ...image.parameters,
    durationSec: { type: 'integer', min: 4, max: 10, required: true, default: 4 },
    aspectRatio: { type: 'enum', enum: ['16:9'], required: false },
    generateAudio: { type: 'boolean', required: false, default: true },
  },
} satisfies GenerationInput['profile']

function videoInput(models: unknown): GenerationInput {
  const request = input(models)
  request.req.name = 'generate_video'
  return {
    ...request,
    kind: 'video',
    profile: video,
    args: { prompt, seconds: 6, generateAudio: false, size: '1280x720', sourceNodeIds: ['b', 'a'] },
    references: [
      { role: 'audio_reference', assetId: flow.GEN_AUDIO, versionId: flow.GEN_AUDIO_VERSION },
      { role: 'reference', assetId: flow.GEN_IMAGE_OWNER, versionId: flow.GEN_IMAGE_OWNER_VERSION },
    ],
  }
}

test('IC-010 两镜定稿整段静音六秒，音图引用保序，单笔视频归档', async (t) => {
  const fx = await withVideoPrices(await flow.startGenerationFixture(), video)
  t.after(() => fx.close())
  const sim = fx.harness.simulator
  seedLProfile(sim, fx.ns, video)
  const gateway = videoLoopback(fx)
  const firstVideo = videoInput(gateway)
  const execute = await prepareVisual(firstVideo)
  firstVideo.req.options.confirmation = await gateway.confirmPrice(100)
  assert.equal(modelRequests(sim).length, 0)
  const result = await execute()
  assert.equal(result.status, 'succeeded')
  assert.equal(result.artifacts.length, 1)
  assert.equal(result.artifacts[0]?.durationMs, 6000)
  assert.equal(modelRequests(sim).length, 1)
  const order = modelSubmitBody(modelRequests(sim)[0]!)
  assert.deepEqual(order.parameters, { prompt, durationSec: 6, generateAudio: false, aspectRatio: '16:9' })
  const { generation } = order.input as {
    generation: { references: { role: string }[]; resolution: string; aspectRatio: string }
  }
  assert.deepEqual(
    generation.references.map((r) => r.role),
    ['audio_reference', 'reference'],
  )
  assert.equal(generation.resolution, '720p')
  assert.equal(generation.aspectRatio, '16:9')
  const defaults = videoInput(gateway)
  defaults.req.key = 'ica-video-defaults'
  delete defaults.args.seconds
  delete defaults.args.generateAudio
  const defaultPlan = await prepareVisual(defaults)
  defaults.req.options.confirmation = await gateway.confirmPrice(100)
  assert.equal(modelRequests(sim).length, 1)
  assert.equal((await defaultPlan()).artifacts[0]?.durationMs, 4000)
  assert.equal(modelRequests(sim).length, 2)
})

test('IC-010 张数、空编辑、未发布档案、引用及视频选项超档均拒绝，不截断或拆单', async () => {
  let orders = 0
  const gateway = {
    async preflightProjectGeneration() {
      return { status: 200 }
    },
    async generateProjectArtifacts() {
      orders++
    },
  }
  for (const count of [11, 12, 13, 14, 15, 0, 1.5, 3]) {
    const request = input(gateway)
    request.args.count = count
    await assert.rejects(
      prepareVisual(request),
      count >= 11 ? /10/ : { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' },
    )
  }
  const edit = input(gateway)
  edit.req.name = 'edit_image'
  await assert.rejects(prepareVisual(edit), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  const missing = input(gateway)
  missing.profile = { ...image }
  delete missing.profile.generation
  await assert.rejects(prepareVisual(missing), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  for (const args of [
    { seconds: 11 },
    { seconds: 0 },
    { seconds: -1 },
    { size: '1080p' },
    { size: '9:16' },
    { count: 2 },
  ]) {
    const request = videoInput(gateway)
    Object.assign(request.args, args)
    await assert.rejects(prepareVisual(request), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  }
  const excessive = videoInput(gateway)
  excessive.references.push(reference('third'))
  await assert.rejects(prepareVisual(excessive), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  assert.equal(orders, 0)
})

test('IC-010 查无原单或回执与档案不符时停止，禁止自动补交', async () => {
  let orders = 0
  for (const recovered of [null, { ...ready, configVersion: 2 }, { ...ready, profileKey: 'other' }]) {
    const request = input({
      async preflightProjectGeneration() {},
      async recoverOrder() {
        return recovered
      },
      async generateProjectArtifacts() {
        orders++
      },
    })
    const plan = await prepareVisual(request)
    request.req.recovering = true
    await assert.rejects(plan(), { code: 'ASSISTANT_INVOCATION_FAILED' })
  }
  assert.equal(orders, 0)
})

function planWithReceipt(body: unknown) {
  return prepareVisual(
    input({
      async preflightProjectGeneration() {},
      async generateProjectArtifacts() {
        return { body }
      },
    }),
  )
}

test('IC-010 归档缺项、错版或摘要不符不能返回部分成功', async () => {
  for (const registered of [
    receipt.registered.slice(1),
    [...receipt.registered].reverse(),
    receipt.registered.map((r) => ({ ...r, version: { ...r.version, sha256: 'b'.repeat(64) } })),
  ]) {
    const plan = await planWithReceipt({ ...receipt, registered })
    await assert.rejects(plan(), { code: 'ASSISTANT_INVOCATION_FAILED' })
  }
})

test('IC-010 取消与失败仅公开订单标识、状态和错误码', async () => {
  for (const status of ['cancelled', 'failed']) {
    const order = { ...invocation, status, error: { code: 'MODEL_STOPPED', retryable: false } }
    const plan = await planWithReceipt({ invocation: order })
    assert.deepEqual(await plan(), {
      status,
      taskId: 'task-1',
      usageId: 'usage-1',
      code: 'MODEL_STOPPED',
      artifacts: [],
    })
  }
})

test('IC-010 视频枚举时长只采用已发布选项，静音不得被忽略', async () => {
  const request = videoInput({
    async preflightProjectGeneration(_: unknown, body: { parameters: unknown }) {
      assert.deepEqual(body.parameters, { prompt, aspectRatio: '16:9', duration: '6', generateAudio: false })
    },
  })
  const { aspectRatio, generateAudio } = video.parameters
  const duration = { type: 'enum' as const, required: true, enum: ['6', '10'] }
  request.profile = { ...video, parameters: { ...image.parameters, aspectRatio, generateAudio, duration } }
  assert.equal(typeof (await prepareVisual(request)), 'function')
  request.args.seconds = 8
  await assert.rejects(prepareVisual(request), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  request.args.seconds = 6
  delete request.profile.parameters.generateAudio
  await assert.rejects(prepareVisual(request), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
})

async function checkEdit(fx: flow.GenerationFixture) {
  const request = input(loopback(fx))
  request.req.name = 'edit_image'
  request.req.key = 'ica-edit-order'
  request.args.sourceNodeIds = ['b', 'a']
  request.references = [
    { role: 'reference', assetId: flow.GEN_IMAGE_SECOND, versionId: flow.GEN_IMAGE_SECOND_VERSION },
    { role: 'reference', assetId: flow.GEN_IMAGE_OWNER, versionId: flow.GEN_IMAGE_OWNER_VERSION },
  ]
  const execute = await prepareVisual(request)
  assert.equal((await execute()).artifacts.length, 2)
  const calls = modelRequests(fx.harness.simulator)
  assert.equal(calls.length, 2)
  const { generation } = modelSubmitBody(calls[1]!).input as {
    generation: { references: { sample: { assetVersionId: string } }[] }
  }
  assert.deepEqual(
    generation.references.map((r) => r.sample.assetVersionId),
    [flow.GEN_IMAGE_SECOND_VERSION, flow.GEN_IMAGE_OWNER_VERSION],
  )
}

test('IC-010 通用媒体为空时仅展示已授权且声明视频类型和能力的专用档案', profiles.checkVideoConfig)
test('IC-010 语音用途兼容新旧合成能力，拒绝错用途、撤权及视频能力', profiles.checkAudioConfig)
test('IC-010 专用视频恢复查无原单时无确认不得送单', profiles.checkMissingOrder)
test('IC-010 视频档案冲突、错版、能力和用途错配均不核价，不下单', profiles.checkInvalidProfiles)
test('IC-010 仅有显式视频能力的档案核价和执行使用同款同版，错用途回执拒收', profiles.checkPinnedProfile)
test('IC-010 同时存在专用档案时旧视频按通用媒体原键恢复', profiles.checkLegacyRecovery)
