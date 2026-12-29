import { approveEstimate, canvasEstimate } from './support/canvas-video-estimate.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import * as client from '../app/ic-001/canvas/canvas-node-client.ts'
import { appendTextResult, planNode } from '../app/ic-001/canvas/canvas-node-plan.ts'
import { nodeRequest } from '../app/ic-001/canvas/canvas-node-request.ts'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../lib/model-settings-types.ts'

const timeout = { timeout: 5000 }
const time = '2026-12-25T00:00:00Z'
function scenario(kind = 'text', metadata: Record<string, unknown> = {}) {
  const profile: ModelCapability = {
    purpose: kind === 'text' ? 'text.generate' : 'media.generate',
    profileKey: 'demo',
    modelId: 'studio',
    displayName: '合成',
    provider: 'simulator',
    available: true,
    unavailableReason: null,
    authorization: { authorized: true, state: 'active', expiresAt: null },
    rateLimit: null,
    parameters: {},
    capabilities: [kind === 'text' ? 'text.generate' : 'generation.' + kind],
    configVersion: 2,
  }
  const canvas: CanvasProject = {
    id: 'demo',
    name: '合成',
    version: 3,
    status: 'active',
    createdAt: time,
    updatedAt: time,
    deletedAt: null,
    document: {
      nodes: [
        {
          id: 'target',
          title: '配置',
          type: 'config',
          position: { x: 0, y: 0 },
          width: 240,
          height: 140,
          ports: [{ id: 'out', direction: 'output', mediaType: 'any' }],
          metadata: { generationMode: kind, ...metadata },
        },
      ],
      edges: [],
      media: [],
      viewport: { x: 0, y: 0, k: 1 },
      backgroundMode: 'blank',
      showImageInfo: false,
      chatSessions: [],
      activeChatId: null,
      agentConfig: null,
      autoTitlePending: false,
      sidePanel: { open: false, width: 270 },
      agentPanel: { open: false, width: 360 },
    },
  }
  return { profile, canvas, workspaceId: 'space', nodeId: 'target', draft: '  山风\n吹过。  ', projectId: '' }
}
type Body = Record<string, unknown>
function isolateStorage(t: TestContext) {
  const storage = new Map<string, string>()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
}
function offline(t: TestContext, run: client.NodeRun) {
  isolateStorage(t)
  const posts: Body[] = []
  const queries: string[] = []
  const stub = {
    posts,
    queries,
    profile: structuredClone(run.profile),
    canvas: structuredClone(run.canvas),
    preflight: (body: Body): Body => ({ ...body, configVersion: 2 }),
    failAt: 0,
  }
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/canvases/demo')) return ok({ canvas: stub.canvas })
    if (path.includes('/models/capabilities?')) return ok({ profiles: [stub.profile] })
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Body) : undefined
    if (path.endsWith('/video/recover'))
      return Response.json({ code: 'VIDEO_ORDER_NOT_FOUND' }, { status: 404 })
    if (path.endsWith('/video/quote')) return ok({ quote: canvasEstimate })
    if (path.endsWith('/preflight') && body) return ok({ preflight: stub.preflight(body) })
    if (path.endsWith('/document') && body) {
      posts.push(body)
      return ok({ canvas: { ...stub.canvas, document: body.document, version: 4 } })
    }
    return reply(path, body)
  })
  const ok = (data: Body) => Response.json({ status: 'ok', ...data })
  function reply(path: string, body?: Body) {
    if (body) posts.push(body)
    else queries.push(path)
    if (!path.includes('/models/invocations') || (body && posts.length === stub.failAt))
      return Response.json({}, { status: 503 })
    const invocationId = body ? 'inv_' + posts.length : path.split('/').at(-1)
    return ok({
      replayed: false,
      invocation: {
        ...run.profile,
        invocationId,
        status: 'succeeded',
        credentialAlias: 'offline',
        parameters: {},
        inputDigest: 'a'.repeat(64),
        providerRequestId: null,
        cancelRequested: false,
        output: { text: '回写 ' + invocationId },
        error: null,
        usage: null,
        createdAt: time,
        updatedAt: time,
        completedAt: time,
      },
    })
  }
  return stub
}
function connect(run: client.NodeRun) {
  const doc = run.canvas.document
  doc.nodes.push({
    ...doc.nodes[0]!,
    id: 'pic',
    type: 'image',
    metadata: { assetReference: { assetId: 'asset', versionId: 'v1' } },
  })
  doc.edges.push({ id: 'edge', fromNodeId: 'pic', fromPortId: 'out', toNodeId: 'target', toPortId: 'in' })
}
test('预检调换素材版本、角色或参数时不提交', timeout, async (t) => {
  const run = scenario('image')
  run.projectId = 'project'
  connect(run)
  const stub = offline(t, run)
  for (const patch of [{ versionId: 'v2' }, { role: 'mask' }, { assetId: 'other' }, null]) {
    stub.preflight = (body) => ({
      ...body,
      configVersion: 2,
      references: [
        { role: 'reference', assetId: 'asset', versionId: 'v1', mediaType: 'image/png', ...patch },
      ],
      ...(patch ? {} : { parameters: { prompt: '其他' } }),
    })
    await assert.rejects(client.runNode(run), /预检/u)
  }
  assert.equal(stub.posts.length, 0)
})
test('原单不能绑定到改变后的输入', timeout, async (t) => {
  const run = scenario()
  const stub = offline(t, run)
  const result = await client.runNode(run)
  await assert.rejects(client.runNode({ ...run, draft: '另一段' }, result.id), /原单/u)
  assert.equal(stub.posts.length, 1)
  assert.equal(stub.queries.length, 0)
})
test('按已发布枚举、草稿和水印下发，拒绝不支持的值', timeout, () => {
  const run = scenario('video', { seconds: '6', watermark: 'false', mode: 'draft', generateAudio: 'true' })
  const { profile, canvas } = run
  const flag = { type: 'boolean' as const, required: false }
  profile.parameters = {
    duration: { type: 'enum', enum: ['6', '10'], required: true },
    watermark: flag,
    draft: flag,
    generateAudio: flag,
  }
  const plan = planNode(canvas.document, run.nodeId, '山风')
  const meta = canvas.document.nodes[0]!.metadata
  const params = (patch: Body) => nodeRequest(plan, { ...meta, ...patch }, profile).parameters
  assert.deepEqual(params({}), {
    prompt: '山风',
    duration: '6',
    watermark: false,
    draft: true,
    generateAudio: true,
  })
  assert.throws(() => params({ seconds: 7 }), /时长/u)
  assert.throws(() => params({ generateAudio: 'yes' }), /generateAudio/u)
  delete profile.parameters.watermark
  assert.throws(() => params({}), /watermark/u)
})
test('空白文本原位写回，同一回执只保存一次', timeout, () => {
  const doc = scenario().canvas.document
  const target = doc.nodes[0]!
  target.type = 'text'
  const result = { id: 'inv', output: ' 等风。\n' }
  const saved = appendTextResult(doc, target, result, '合成')
  assert.equal(saved.nodes.length, 1)
  assert.equal(saved.nodes[0]!.metadata.content, result.output)
  assert.deepEqual(appendTextResult(saved, target, result, '合成'), saved)
})

test('两目标完整消息、部分失败后复用原单，同批一次写回，撤权后不得保存', timeout, async (t) => {
  const run = { ...scenario('text', { count: 2 }), systemPrompt: '  限两行。\n保留标点！  ' }
  const stub = offline(t, run)
  stub.failAt = 2
  await assert.rejects(client.runNodes(run))
  const results = await client.runNodes(run)
  assert.deepEqual(
    results.map((r) => r.id),
    ['inv_1', 'inv_3'],
  )
  assert.equal(stub.posts.length, 3)
  const keys = stub.posts.map((b) => b.idempotencyKey)
  assert.notEqual(keys[0], keys[1])
  assert.equal(keys[1], keys[2])
  assert.deepEqual(
    [...stub.posts],
    keys.map((idempotencyKey) => ({
      purpose: 'text.generate',
      profileKey: 'demo',
      parameters: {},
      idempotencyKey,
      input: {
        messages: [
          { role: 'system', content: '限两行。\n保留标点！' },
          { role: 'user', content: '山风\n吹过。' },
        ],
      },
    })),
  )
  assert.deepEqual(await client.runNodes(run), results)
  assert.equal(stub.posts.length, 3)
  stub.profile.authorization.authorized = false
  await assert.rejects(client.saveNodeText(run, results), /授权/u)
  stub.profile.authorization.authorized = true
  await client.saveNodeText(run, results)
  const saved = stub.posts.at(-1)!
  assert.equal(saved.expectedVersion, 3)
  const doc = saved.document as CanvasProject['document']
  assert.deepEqual(
    doc.nodes.slice(1).map((n) => n.metadata.content),
    ['回写 inv_1', '回写 inv_3'],
  )
  assert.deepEqual(
    doc.edges.map((e) => e.toNodeId),
    doc.nodes.slice(1).map((n) => n.id),
  )
  assert.equal(stub.posts.length, 4)
})
test('篡改画布、撤销或更换档案版本都不提交', timeout, async (t) => {
  const run = scenario()
  const stub = offline(t, run)
  stub.canvas.id = 'other'
  await assert.rejects(client.runNode(run), /画布/u)
  stub.canvas.id = run.canvas.id
  stub.profile.configVersion++
  await assert.rejects(client.runNode(run), /授权或版本/u)
  stub.profile.configVersion--
  stub.profile.authorization.state = 'revoked'
  await assert.rejects(client.runNode(run), /授权或版本/u)
  assert.equal(stub.posts.length, 0)
})
test('文本看图、孤立引用、未支持的高级元素均零提交', timeout, async (t) => {
  const run = scenario()
  connect(run)
  const stub = offline(t, run)
  await assert.rejects(client.runNode(run), /媒体引用/u)
  await assert.rejects(client.runNode({ ...run, draft: '@[node:lost]' }), /断开/u)
  const video = scenario('video', { klingElementList: [{ name: '合成' }] })
  const target = video.canvas.document.nodes[0]!
  assert.throws(
    () => nodeRequest(planNode(video.canvas.document, target.id, '合成'), target.metadata, video.profile),
    /高级参数/u,
  )
  assert.equal(stub.posts.length, 0)
})
test('可见目标数量优先，普通文本保持单目标，异常数量不放大请求', timeout, async (t) => {
  const run = scenario('text', { count: 3 })
  const stub = offline(t, run)
  for (const count of [-2, 0, 1.2, 16]) {
    await assert.rejects(client.runNodes({ ...run, textCount: count }), /数量/u)
  }
  assert.equal(stub.posts.length, 0)
  const single = await client.runNodes({ ...run, textCount: 1, systemPrompt: ' ' })
  assert.equal(single.length, 1)
  assert.deepEqual(stub.posts[0]?.input, { messages: [{ role: 'user', content: '山风\n吹过。' }] })
  stub.canvas.document.nodes[0]!.type = 'text'
  assert.equal((await client.runNodes({ ...run, textCount: 15 })).length, 1)
})
test('直连草稿质量进入顶层分辨率，首尾帧与显式宽高比冲突时拒绝', timeout, () => {
  const run = scenario('video', { mode: 'draft', vquality: '480', seconds: '6', firstFrameNodeId: 'pic' })
  run.profile.provider = 'seedance'
  run.profile.parameters = {
    aspectRatio: { type: 'enum', enum: ['adaptive'], required: false },
    durationSec: { type: 'integer', required: true },
    draft: { type: 'boolean', required: false },
  }
  connect(run)
  const doc = run.canvas.document
  const plan = planNode(doc, run.nodeId, '山风')
  const request = (extra: Body) => nodeRequest(plan, { ...doc.nodes[0]!.metadata, ...extra }, run.profile)
  assert.deepEqual(request({}), {
    purpose: 'media.generate',
    profileKey: 'demo',
    kind: 'video',
    count: 1,
    references: [{ role: 'first_frame', assetId: 'asset', versionId: 'v1' }],
    aspectRatio: 'adaptive',
    resolution: '480p',
    parameters: { prompt: '山风', durationSec: 6, draft: true },
  })
  assert.throws(() => request({ vquality: '720' }), /480p/u)
  assert.throws(() => request({ size: '16:9' }), /自适应/u)
  assert.throws(() => request({ seconds: 3 }), /时长/u)
})
test('预检后撤权、素材真实类型不符均阻止生成', timeout, async (t) => {
  const run = scenario('image')
  run.projectId = 'project'
  connect(run)
  const stub = offline(t, run)
  for (const type of ['video/mp4', 'image/png']) {
    stub.preflight = (body) => {
      if (type === 'image/png') stub.profile.authorization.authorized = false
      return {
        ...body,
        configVersion: 2,
        references: [{ role: 'reference', assetId: 'asset', versionId: 'v1', mediaType: type }],
      }
    }
    await assert.rejects(client.runNodes(run), type === 'image/png' ? /授权/u : /预检/u)
  }
  assert.equal(stub.posts.length, 0)
})
test('面板选项仅覆盖已发布字段，预检后按原值完整提交', timeout, async (t) => {
  const run = scenario('video', { seconds: '6', generateAudio: 'false' })
  run.projectId = 'project'
  run.profile.parameters = {
    duration: { type: 'enum', required: true, enum: ['6', '10'] },
    generateAudio: { type: 'boolean', required: false },
    watermark: { type: 'boolean', required: false },
  }
  const stub = offline(t, run)
  approveEstimate(t)
  const videoOptions = { seconds: '10', generateAudio: 'true', watermark: 'false' }
  await assert.rejects(client.runNodes({ ...run, videoOptions }), /视频|请求/u)
  assert.equal(stub.posts[0]?.confirmation, 'b'.repeat(64))
  assert.deepEqual(stub.posts[0]?.expectedModel, { modelId: 'studio', configVersion: 2 })
  assert.deepEqual(stub.posts[0]?.parameters, {
    prompt: '山风\n吹过。',
    duration: '10',
    generateAudio: true,
    watermark: false,
  })
  delete stub.profile.parameters.watermark
  await assert.rejects(client.runNodes({ ...run, videoOptions }), /watermark/u)
  assert.equal(stub.posts.length, 1)
})

test('OPT-JIMENG 画布按非直连档案选择分辨率和时长，拒绝未发布档位', timeout, () => {
  const run = scenario('video')
  const plan = planNode(run.canvas.document, run.nodeId, '山风')
  const profile = {
    ...run.profile,
    provider: 'jimeng',
    modelId: 'seedance2.0mini',
    parameters: {
      prompt: { type: 'string' as const, required: false },
      durationSec: { type: 'integer' as const, required: false, min: 5, max: 7, default: 6 },
    },
    generation: {
      kinds: ['video'],
      workflows: [],
      referenceRoles: [],
      maxCount: 1,
      maxReferences: 0,
      aspectRatios: ['9:16'],
      resolutions: ['720p'],
      modes: ['text2video'],
    },
  }
  const request = (meta: Body) => nodeRequest(plan, meta, profile)
  assert.deepEqual(request({ vquality: '720' }), {
    purpose: 'media.generate',
    profileKey: 'demo',
    kind: 'video',
    count: 1,
    parameters: { prompt: '山风', durationSec: 6 },
    resolution: '720p',
    aspectRatio: '9:16',
    references: [],
  })
  for (const meta of [{ seconds: 8 }, { vquality: '1080' }, { mode: 'draft' }, { size: '1:1' }, { count: 2 }])
    assert.throws(() => request(meta))
})
