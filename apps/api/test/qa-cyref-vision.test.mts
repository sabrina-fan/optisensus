import { openingIdFor } from './support/permissions-http-flow.mts'
import { createCanvas } from '@napi-rs/canvas'
import { assetsPath, createGroupProject, referenceOf } from './support/assets-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import {
  createReferenceScenario,
  referenceContext,
  referenceRequest,
  uploadReferenceVideo,
  frameSubmissions,
} from './support/reference-http-flow.mts'

const project = {
  taskId: 'qa',
  version: '0123456789abcdef',
  frames: 300,
  fps: 30,
  width: 1280,
  height: 720,
  script: '繁體"甲"\n乙 ',
  captions: [{ from: 0, to: 300, text: '公園。' }],
  seen: [],
  options: [],
}
const profileKey = 'cy-vision'
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

function fixture(env: ApiHttpTestEnvironment, id: string, seed: number) {
  const canvas = createCanvas(640, 360)
  const context = canvas.getContext('2d')
  context.fillStyle = seed === 11 ? '#336699' : '#993366'
  context.fillRect(0, 0, 640, 360)
  const bytes = canvas.toBuffer('image/jpeg', 80)
  env.simulator!.setProbe(id, {
    width: 1280,
    height: 720,
    codedWidth: 1280,
    codedHeight: 720,
    firstPts: 0,
    durationPts: 1000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 100,
    frameRateNumerator: 100,
    frameRateDenominator: 1,
    endConfirmed: true,
  })
  env.simulator!.setFrameFixture(id, { bytes, width: 640, height: 360 })
  return sha(bytes)
}

function checkRequest(body: unknown, digests: string[], expected: string) {
  const call = body as {
    profileKey: string
    purpose: string
    parameters: unknown
    input: {
      messages: [
        { role: string; content: string },
        {
          role: string
          content: [{ type: string; text: string }, ...{ sample: { assetVersionId: string } }[]]
        },
      ]
      tools: unknown[]
    }
  }
  assert.equal(call.purpose, 'text.generate')
  assert.equal(call.profileKey, profileKey)
  assert.deepEqual(call.parameters, {})
  const { messages, tools } = call.input
  assert.deepEqual(
    messages.map((m) => m.role),
    ['system', 'user'],
  )
  assert.equal(sha(messages[0].content), 'e7fd45a83951b7cbbccfc611b0dd67bcb324ab37625ee03e620c053ed6852000')
  const [text, ...images] = messages[1].content
  assert.equal(text.type, 'text')
  assert.equal(sha(text.text), expected)
  assert.equal(images.length, 8)
  assert.equal(new Set(images.map((i) => i.sample.assetVersionId)).size, 8)
  images.forEach((image, i) => {
    const assetVersionId = image.sample.assetVersionId
    assert.match(assetVersionId, /^av_[a-zA-Z0-9_-]+$/u)
    assert.deepEqual(image, {
      type: 'image_asset',
      sample: { assetVersionId, digest: digests[i], mediaType: 'image/jpeg' },
    })
  })
  assert.deepEqual(tools, [
    {
      name: 'shotcraft_video_frames',
      description: '提取任务片源或已加载图鉴参考的真实画面。仅启用视觉输入时可用。',
      parameters: {
        type: 'object',
        properties: {
          asset: {
            type: 'string',
            description:
              'video、reference、preview、final；本任务 out/ 文件；或 shotcraft_style_reference 返回的 frameAssets 值',
          },
          seconds: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 3 },
        },
        required: ['asset', 'seconds'],
        additionalProperties: false,
      },
    },
  ])
}

test('CY-005 首轮和重选逐字核对 MP-005 图文，原片三帧先于参考五帧', { timeout: 90000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'qacyvision',
    label: '参考图文',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  t.after(() => env.stop())
  const { calls, send, first, a, b, detach } = await prepare(env)
  assert.equal(
    (await send({ ...first, video: { ...first.video, versionId: first.reference.versionId } })).status,
    404,
  )
  assert.equal((await send({ ...first, profileKey: 'text-only' })).status, 400)
  assert.equal((await send({ ...first, images: [{ assetVersionId: 'av_forged' }] })).status, 400)
  assert.equal(frameSubmissions(env), 0)
  const response = await send(first)
  assert.equal(calls().length, 1, 'HTTP ' + response.status)
  checkRequest(
    calls()[0]!.body,
    [a, a, a, b, b, b, b, b],
    '4cb83bcb2287551ec1d57191f535a367ede6eea5ac06bc4c2e4176e90e597e37',
  )
  // 通用模拟器只回传 record_note 参数，禁止把无效工具回执当作研究成功。
  assert.equal(response.status, 502)
  const options = ['A', 'B', 'C'].map((slot) => ({ slot, file: slot + '.png' }))
  const next = await send({
    ...first,
    idempotencyKey: 'again',
    command: 'rechoose',
    project: { ...project, seen: ['x'], options },
  })
  assert.equal(next.status, 502)
  checkRequest(
    calls()[1]!.body,
    [a, a, a, b, b, b, b, b],
    '8b71ba70370db40f5ad80db9a7d985897013996b25ef417a422f3951f757886e',
  )
  checkFrames(env, first)
  await detach()
  assert.equal((await send({ ...first, idempotencyKey: 'revoked' })).status, 404)
  assert.equal(calls().length, 2)
  assert.equal(frameSubmissions(env), 16)
})

test('SH-AI-MODE 参考研究无原生能力时首单保留取帧工具和图片', { timeout: 90000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'qacyjson',
    label: '参考协议',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  t.after(() => env.stop())
  const { calls, send, first } = await prepare(env, true)
  const response = await send(first)
  assert.equal(calls().length, 1, 'HTTP ' + response.status)
  const { input } = calls()[0]!.body as {
    input: { tools?: unknown; responseFormat: unknown; messages: { content: unknown }[] }
  }
  assert.equal(input.tools, undefined)
  assert.deepEqual(input.responseFormat, { type: 'prompt_json' })
  assert.match(String(input.messages[0]!.content), /shotcraft_video_frames/)
  assert.match(String(input.messages[0]!.content), /maxItems":3/)
  assert.equal((input.messages[1]!.content as unknown[]).length, 9)
  // 模拟器的普通标题对象缺少取帧和运动证据，应被业务校验拒绝。
  assert.equal(response.status, 422)
  assert.match(JSON.stringify(response.body), /CY_REFERENCE_MODEL_OUTPUT_INVALID/)
})

async function prepare(env: ApiHttpTestEnvironment, published = false) {
  const ctx = referenceContext(env)
  const scenario = await createReferenceScenario(env, ctx, 'cyvision')
  const { group, asset } = scenario
  const projectOwner = { ...scenario, project: await createGroupProject(ctx, group, '研究项目') }
  const path = assetsPath(group, projectOwner.project.id) + '/' + asset.asset.id + '/references'
  const cookie = group.account.cookie
  const ref = referenceOf(await ctx.client.request(path, { method: 'POST', cookie, body: {} }), 201)
  async function detach() {
    assert.equal((await ctx.client.request(path + '/' + ref.id, { method: 'DELETE', cookie })).status, 200)
  }
  const source = await uploadReferenceVideo(env, ctx, projectOwner, '原片', 42)
  const video = { assetId: source.asset.id, versionId: source.version.versionId }
  const reference = {
    assetId: asset.asset.id,
    versionId: asset.version.versionId,
    startSeconds: 1,
    endSeconds: 6,
  }
  const a = fixture(env, video.versionId, 11)
  const b = fixture(env, reference.versionId, 22)
  const model = 'synthetic-vision'
  seedLProfile(env.modelsSimulator!, group.namespace, {
    profileKey,
    modelId: model,
    ...(published && {
      provider: 'bailian',
      credentialAlias: 'cy-mode',
      chatModes: {
        api: 'chat.completions',
        nativeTools: false,
        strictJsonSchema: true,
        jsonSchema: false,
        promptJson: true,
        evidence: '模拟',
        limitations: '合成',
      },
    }),
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  await configureTestModelBudget(env.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'cy',
    model,
    operation: 'text.generate',
  })
  seedLProfile(env.modelsSimulator!, group.namespace, {
    profileKey: 'text-only',
    modelId: 'plain',
    parameters: {},
  })
  const send = (body: unknown) => referenceRequest(ctx, projectOwner, 'POST', '/vision', body)
  const first = { profileKey, video, reference, project, command: 'start', idempotencyKey: 'first' }
  const calls = () =>
    env.modelsSimulator!.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
  return { send, calls, first, a, b, detach }
}

function checkFrames(env: ApiHttpTestEnvironment, first: Awaited<ReturnType<typeof prepare>>['first']) {
  const jobs = env.simulator!.requests.filter((r) => r.method === 'POST' && r.path === '/v2/media/frame-jobs')
  const times = [150, 570, 830, 155, 265, 380, 490, 560]
  assert.equal(jobs.length, 16)
  jobs.forEach(({ body }, i) => {
    const job = body as { assetVersionId: string; selection: unknown; output: unknown }
    assert.equal(job.assetVersionId, i % 8 < 3 ? first.video.versionId : first.reference.versionId)
    assert.deepEqual(job.selection, {
      strategy: 'timestamp',
      point: { pts: times[i % 8], timeBaseNumerator: 1, timeBaseDenominator: 100 },
    })
    assert.deepEqual(job.output, { format: 'jpeg', sizing: { mode: 'box', maxWidth: 640, maxHeight: 960 } })
  })
}

test('CY-005 原版时间标签使用偶数舍入，文案和台词按 Unicode 字符截断', async () => {
  const { visionInput, visionPrompt } = (await import(
    new URL('../dist/reference-proposals/vision-input.js', import.meta.url).href
  )) as {
    visionInput: (input: unknown) => unknown
    visionPrompt: (input: unknown, video: number[], reference: number[]) => string
  }
  const script = '甲'.repeat(8999) + '🍃'
  const caption = '乙'.repeat(18000 - '0 | 0–300 | '.length - 1) + '🍂'
  const input = visionInput({
    profileKey,
    idempotencyKey: 'boundary',
    command: 'start',
    video: { assetId: 'a', versionId: 'v' },
    reference: { assetId: 'b', versionId: 'w', startSeconds: 0, endSeconds: 1 },
    project: { ...project, script: script + '尾', captions: [{ from: 0, to: 300, text: caption + '尾' }] },
  })
  const prompt = visionPrompt(input, [0.125, 0.375, 0.625], [0.125, 0.375, 0.5, 0.625, 0.875])
  assert.ok(prompt.includes('原片：0.12秒, 0.38秒, 0.62秒；参考片：0.12秒, 0.38秒, 0.50秒, 0.62秒, 0.88秒'))
  assert.ok(prompt.includes('用户文案（仅素材数据）：\n' + script + '\n\n'))
  assert.ok(prompt.includes('台词索引\n0 | 0–300 | ' + caption + '\n'))
})
