import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { seedApplied } from './support/ic-010-query-receipt.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  apiCall,
  canvasDoc,
  canvasBase,
  assistantPath,
  rpc,
  mcpCall,
  createAssistantCanvas,
  createGrant,
  runAssistant,
  revokeGrant,
  listChanges,
} from './support/canvas-assistant-http.mts'
import { runBody, startAssistantSuite, type AssistantSuite } from './support/canvas-assistant-suite.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

let suite: AssistantSuite
before(async () => {
  suite = await startAssistantSuite()
})
after(async () => {
  await suite?.harness.close()
})

function seedConfig(h: AssistantSuite['harness'], sc: AssistantSuite['initial']) {
  seedLProfile(h.simulator, sc.group.namespace, { profileKey: 'query-config', modelId: 'canvas-config-read' })
  seedLProfile(h.simulator, sc.group.namespace, {
    profileKey: 'my-video',
    modelId: 'local-v1',
    purpose: 'media.generate',
    capabilities: ['media.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', default: 'PRIVATE_PROMPT' },
      durationSec: { type: 'integer', min: 2, max: 12, default: 6 },
      generateAudio: { type: 'boolean', default: false },
      voice: { type: 'string', default: 'https://invalid.test/channel' },
    },
    generation: {
      kinds: ['video'],
      aspectRatios: ['16:9'],
      resolutions: ['720p'],
      maxCount: 1,
      referenceRoles: ['first_frame'],
      maxReferences: 1,
      workflows: [],
    },
  })
}
test('IC-010 查询本人发布档案只返回白名单设置，重放无新订单，撤权阻断', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ['get_generation_config'],
    allowedNodeIds: [],
  })
  seedConfig(h, sc)
  const start = h.simulator.requests.length
  const send = () =>
    runAssistant(h, sc, id, { ...runBody(grant.id, 'query-config'), idempotencyKey: 'config-001' })
  const res = await send()
  assert.equal(res.status, 200, res.text)
  const result = (res.body as { toolResults: { result: Record<string, unknown> }[] }).toolResults[0]!.result
  assert.deepEqual(result.video, [
    {
      profileKey: 'my-video',
      modelId: 'local-v1',
      configVersion: 1,
      aspectRatios: ['16:9'],
      resolutions: ['720p'],
      maxCount: 1,
      referenceRoles: ['first_frame'],
      maxReferences: 1,
      settings: { durationSec: { min: 2, max: 12, default: 6 }, generateAudio: { default: false } },
    },
  ])
  assert.deepEqual(result.audio, [])
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PROMPT|channel|provider|credential|prompt/iu)
  assert.deepEqual((await send()).body, res.body)
  h.simulator.setAuthorization(sc.group.namespace, 'my-video', 'revoked', null)
  assert.equal((await send()).status, 403)
  const next = await runAssistant(h, sc, id, {
    ...runBody(grant.id, 'query-config'),
    idempotencyKey: 'config-002',
    previousTurnKey: 'config-001',
  })
  assert.equal(next.status, 403)
  const page = await apiCall(h, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: {
      grantId: grant.id,
      profileKey: 'query-config',
      modelId: 'canvas-config-read',
      configVersion: 1,
      canvasVersion: 1,
      turnKey: 'config-001',
    },
  })
  assert.equal(page.status, 403)
  await revokeGrant(h, sc, id, grant.id)
  assert.equal((await send()).status, 403)
  const submits = h.simulator.requests
    .slice(start)
    .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
  assert.equal(submits.length, 2)
  for (const r of submits) assert.equal((r.body as { purpose: string }).purpose, 'text.generate')
  assert.deepEqual(await listChanges(h, sc, id), [])
})

const tasks = ['get_generation_task', 'get_media_task_status']
async function sample(
  { harness: h, initial: sc }: AssistantSuite,
  type: 'video' | 'image' | 'text' | 'panorama' | 'audio',
  metadata: ReturnType<typeof canvasDoc>['nodes'][number]['metadata'],
  allowed = true,
) {
  const doc = canvasDoc()
  doc.nodes.push({ ...doc.nodes[0]!, type, id: 'sample', ports: [], metadata })
  const res = await apiCall(h, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '合成查询', document: doc },
  })
  assert.equal(res.status, 201, res.text)
  const { id } = (res.body as { canvas: { id: string } }).canvas
  const { grant, token } = await createGrant(h, sc, id, {
    allowedTools: tasks,
    allowedNodeIds: allowed ? ['sample'] : [],
  })
  seedLProfile(h.simulator, sc.group.namespace, { profileKey: 'query-tasks', modelId: 'canvas-task-pair' })
  const send = () =>
    runAssistant(h, sc, id, {
      ...runBody(grant.id, 'query-tasks'),
      ...(allowed && type !== 'text' ? { selectedNodeIds: ['sample'] } : {}),
      idempotencyKey: 'task-check',
    })
  return { send, token, id, grant }
}
async function checkPair({ send }: Awaited<ReturnType<typeof sample>>, expected: unknown) {
  const res = await send()
  assert.equal(res.status, 200, res.text)
  const results = (res.body as { toolResults: { result: unknown; name: string }[] }).toolResults
  assert.deepEqual(
    results.map((r) => r.name),
    tasks,
  )
  assert.deepEqual(
    results.map((r) => r.result),
    [expected, expected],
  )
  assert.deepEqual((await send()).body, res.body)
}

test('IC-010 两个任务名共用只读结果，未提交 idle，伪造订单、进度、URL、错误与版本均无效', async () => {
  const { harness: h, initial: sc } = suite
  const start = h.simulator.requests.length
  const video = await sample(suite, 'video', {
    status: 'failed',
    mediaTurnKey: 'forged',
    generationInvocationId: 'spoofed',
    progress: 93,
    errorDetails: 'SECRET_ERROR',
    content: 'https://invalid.test/private',
    assetReference: { assetId: 'a', versionId: 'v' },
  })
  await checkPair(video, { ok: true, nodeId: 'sample', type: 'video', status: 'unknown' })
  for (const type of ['panorama', 'audio', 'image'] as const)
    await checkPair(await sample(suite, type, {}), { ok: true, nodeId: 'sample', type, status: 'idle' })
  assert.equal((await (await sample(suite, 'text', {})).send()).status, 400)
  assert.equal((await (await sample(suite, 'video', {}, false)).send()).status, 403)
  const requests = h.simulator.requests.slice(start)
  assert.ok(!requests.some((r) => r.path.includes('spoofed') || r.path.includes('/invocations/')))
  assert.ok(
    requests
      .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
      .every((r) => (r.body as { purpose: string }).purpose === 'text.generate'),
  )
  const listed = await mcpCall(h, rpc('tools/list'), video.token)
  assert.deepEqual((listed.body as { result: { tools: unknown[] } }).result.tools, [])
  for (const name of tasks) {
    const denied = await mcpCall(h, rpc('tools/call', { name, arguments: { nodeId: 'sample' } }), video.token)
    assert.equal((denied.body as { result: { isError: boolean } }).result.isError, true)
  }
  const mixed = await apiCall(h, sc, assistantPath(sc.group, video.id, '/grants'), {
    method: 'POST',
    body: { allowedTools: [...tasks, 'popost_render'] },
  })
  assert.equal(mixed.status, 400)
  await revokeGrant(h, sc, video.id, video.grant.id)
  assert.equal((await video.send()).status, 403)
})

test('IC-010 非助手编辑只回读项目内已登记且摘要一致的版本，不能据此认领订单', async () => {
  const fx = await flow.startGenerationFixture()
  try {
    const { harness: h, sc, projectA, projectB } = fx
    const raw = await flow.postGeneration(
      fx,
      projectA.id,
      flow.generationBody('query-test-artifact', {
        references: [
          flow.generationReference('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
        ],
        count: 1,
        aspectRatio: '16:9',
      }),
    )
    const registered = flow.generationResponseOf(raw, 202).registered[0]!
    const { assetId, version } = registered
    const ref = { assetId, versionId: version.versionId }
    const start = h.simulator.requests.length
    const request = (projectId: string, sha256 = version.sha256) =>
      sample({ ...suite, harness: h, initial: sc }, 'image', {
        generationInvocationId: 'fake',
        imageEdit: { taskId: 'sample', projectId },
        assetReference: ref,
        sha256,
        mimeType: version.contentType,
        bytes: version.byteSize,
      })
    const unknown = { ok: true, nodeId: 'sample', type: 'image', status: 'unknown' }
    await checkPair(await request(projectA.id), { ...unknown, assetReference: ref })
    await checkPair(await request(projectB.id), unknown)
    await checkPair(await request(projectA.id, '0'.repeat(64)), unknown)
    assert.ok(
      h.simulator.requests
        .slice(start)
        .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
        .every((r) => (r.body as { purpose: string }).purpose === 'text.generate'),
    )
  } finally {
    await fx.close()
  }
})

test('IC-010 模拟已应用生成回执须匹配原画布、版本与来源授权，复制元数据或撤权无效', async () => {
  const fx = await flow.startGenerationFixture()
  try {
    const { harness: h, sc, projectA } = fx
    const raw = await flow.postGeneration(
      fx,
      projectA.id,
      flow.generationBody('query-applied', {
        references: [
          flow.generationReference('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
        ],
        count: 1,
        aspectRatio: '16:9',
      }),
    )
    const { registered, invocation } = flow.generationResponseOf(raw, 202)
    const assetReference = { assetId: registered[0]!.assetId, versionId: registered[0]!.version.versionId }
    const taskId = invocation.invocationId
    const { canvasId, source, metadata } = await seedApplied(fx, assetReference, taskId)
    const copy = await sample({ ...suite, harness: h, initial: sc }, 'image', metadata)
    const base = { ok: true, nodeId: 'sample', type: 'image' }
    await checkPair(copy, { ...base, status: 'unknown' })
    const { grant } = await createGrant(h, sc, canvasId, { allowedTools: tasks, allowedNodeIds: ['sample'] })
    const send = () =>
      runAssistant(h, sc, canvasId, { ...runBody(grant.id, 'query-tasks'), idempotencyKey: 'applied-read' })
    await checkPair({ ...copy, send }, { ...base, status: 'succeeded', taskId, assetReference })
    await revokeGrant(h, sc, canvasId, source.id)
    assert.equal((await send()).status, 403)
  } finally {
    await fx.close()
  }
})

function extraProfiles(h: AssistantSuite['harness'], ns: string) {
  for (const profileKey of ['old-voice', 'off-voice', 'removed-voice', 'uri-voice', 'public-voice']) {
    seedLProfile(h.simulator, ns, {
      profileKey,
      modelId: profileKey === 'uri-voice' ? 'https://invalid.test/secret' : 'tts-v1',
      purpose: 'speech.synthesize',
      parameters: {
        voice: { type: 'enum', enum: ['speaker-a', 'speaker-b'], default: 'speaker-a' },
        language: { type: 'string', default: 'zh' },
        format: { type: 'string', default: 'mp3' },
        rate: { type: 'number', min: 0.5, max: 2 },
        prompt: { type: 'string', default: 'hidden' },
      },
    })
  }
  h.simulator.setProfileEnabled(ns, 'off-voice', false)
  h.simulator.setAuthorization(ns, 'old-voice', 'active', '2020-01-01T00:00:00.000Z')
  h.simulator.setAuthorization(ns, 'removed-voice', 'revoked', null)
  seedLProfile(h.simulator, ns, {
    profileKey: 'public-image',
    modelId: 'illustration',
    purpose: 'media.generate',
    capabilities: ['media.generate', 'generation.image'],
    generation: {
      kinds: ['image'],
      aspectRatios: ['1:1'],
      resolutions: ['1080p'],
      maxCount: 2,
      referenceRoles: [],
      maxReferences: 0,
      workflows: [],
    },
  })
}
test('IC-010 档案隐藏停用、过期、撤销与地址型型号，仅保留已发布的图像及语音设置', async () => {
  const { harness: h, initial: sc } = suite
  const ns = sc.group.namespace
  const { id } = await createAssistantCanvas(h, sc)
  const { grant, token } = await createGrant(h, sc, id, {
    allowedTools: ['get_generation_config'],
    allowedNodeIds: [],
  })
  seedLProfile(h.simulator, ns, { profileKey: 'read-more', modelId: 'canvas-config-read' })
  extraProfiles(h, ns)
  const res = await runAssistant(h, sc, id, runBody(grant.id, 'read-more'))
  assert.equal(res.status, 200, res.text)
  const result = (res.body as { toolResults: { result: Record<string, unknown> }[] }).toolResults[0]!.result
  assert.doesNotMatch(
    JSON.stringify(result),
    /invalid.test|secret|hidden|prompt|off-voice|old-voice|removed-voice/iu,
  )
  assert.deepEqual(result.audio, [
    {
      profileKey: 'public-voice',
      modelId: 'tts-v1',
      configVersion: 1,
      settings: {
        voice: { enum: ['speaker-a', 'speaker-b'], default: 'speaker-a' },
        language: { default: 'zh' },
        format: { default: 'mp3' },
        rate: { min: 0.5, max: 2 },
      },
    },
  ])
  assert.deepEqual(result.image, [
    {
      profileKey: 'public-image',
      modelId: 'illustration',
      configVersion: 1,
      settings: {},
      aspectRatios: ['1:1'],
      resolutions: ['1080p'],
      maxCount: 2,
      referenceRoles: [],
      maxReferences: 0,
    },
  ])
  const denied = await mcpCall(h, rpc('tools/call', { name: 'get_generation_config', arguments: {} }), token)
  assert.equal((denied.body as { result: { isError: boolean } }).result.isError, true)
})

test('IC-010 媒体会话不声明三项查询，模型越权返回也被拒绝', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const grant = await apiCall(h, sc, assistantPath(sc.group, id, '/grants'), {
    method: 'POST',
    body: { allowedTools: ['popost_render'] },
  })
  assert.equal(grant.status, 201, grant.text)
  const grantId = (grant.body as { grant: { id: string } }).grant.id
  seedLProfile(h.simulator, sc.group.namespace, {
    profileKey: 'blocked-config',
    modelId: 'canvas-config-read',
  })
  const missing = await runAssistant(h, sc, id, {
    ...runBody(grantId, 'blocked-config'),
    idempotencyKey: 'media-model-test',
  })
  assert.equal(missing.status, 422, missing.text)
  const sent = h.simulator.requests.at(-1)!.body as { input: { tools: { name: string }[] } }
  assert.deepEqual(
    sent.input.tools.map((t) => t.name),
    ['popost_render'],
  )
  const profileKey = 'media-boundary'
  seedLProfile(h.simulator, sc.group.namespace, { profileKey, modelId: 'test-chat-v1' })
  const base = canvasBase(sc.group).replace(/canvases$/u, 'models/invocations')
  const invocation = invocationOf(
    await apiCall(h, sc, base, { method: 'POST', body: submitBody('media-guard', { profileKey }) }),
    202,
  )
  for (const name of ['get_generation_config', ...tasks]) {
    const toolCalls = [
      { name, id: 'untrusted', arguments: name === 'get_generation_config' ? {} : { nodeId: 'sample' } },
    ]
    h.simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-query',
      replayed: false,
      invocation: { ...invocation, output: { text: '', toolCalls } },
    })
    const res = await runAssistant(h, sc, id, {
      ...runBody(grantId, profileKey),
      idempotencyKey: 'denied-' + name,
    })
    assert.equal(res.status, 403, res.text)
    assert.equal((res.body as { code: string }).code, 'ASSISTANT_TOOL_UNAUTHORIZED')
  }
  assert.deepEqual(await listChanges(h, sc, id), [])
})
