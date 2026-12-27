import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { inspection } from './hypit-sample-fixture.mts'
const { mediaRequest } = (await import(
  new URL('../dist/canvas-assistant/media-history.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/media-history.js')
const { turnId } = (await import(
  new URL('../dist/canvas-assistant/turn-key.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/turn-key.js')
const { AccessError } = (await import(
  new URL('../dist/access-policy.js', import.meta.url).href
)) as typeof import('../src/access-policy.js')

const { mediaProposal } = (await import(
  new URL('../dist/canvas-assistant/media.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/media.js')
const { parseCreateGrantBody } = (await import(
  new URL('../dist/canvas-assistant/policy.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/policy.js')
const { isAssistantToolName } = (await import(
  new URL('../dist/canvas-assistant/catalog.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/catalog.js')

const { isRecord } = (await import(
  new URL('../dist/mp-005-contract-base.js', import.meta.url).href
)) as typeof import('../src/mp-005-contract-base.js')

const name = 'analyze_video'
const args = { nodeId: 'clip', question: '字幕有何变化？', startMs: 0, endMs: 2000, detailed: true }
function proposal(input: Record<string, unknown>, ids = ['clip']) {
  return mediaProposal(
    {
      document: {
        nodes: [{ id: 'clip', type: 'video', metadata: { status: 'success' } }],
      } as unknown as Parameters<typeof mediaProposal>[0]['document'],
      allowedTools: new Set([name]),
      allowedNodeIds: new Set(ids),
    },
    { id: 'ask', name, arguments: input },
  )
}
test('IC-010 视频问题只可单独授予媒体会话，提案须确认且拒绝非法区间和未授权来源', () => {
  assert.equal(
    parseCreateGrantBody({ allowedTools: [name], allowedNodeIds: ['clip'], videoAnalysisVersion: 1 }).ok,
    true,
  )
  assert.equal(parseCreateGrantBody({ allowedTools: [name], allowedNodeIds: ['clip'] }).ok, false)
  assert.equal(parseCreateGrantBody({ allowedTools: ['get_node'], videoAnalysisVersion: 1 }).ok, false)
  assert.equal(parseCreateGrantBody({ allowedTools: [name, 'get_node'] }).ok, false)
  assert.equal(isAssistantToolName(name), false)
  assert.equal(proposal(args).result.status, 'awaiting_confirmation')
  assert.throws(() => proposal(args, []))
  for (const extra of [
    { url: 'invalid' },
    { endMs: 0 },
    { startMs: undefined },
    { question: ' ' },
    { detailed: 1 },
    { endMs: 16001 },
    { startMs: -1 },
    { question: 'a\0b' },
  ])
    assert.throws(() => proposal({ ...args, ...extra }))
})

const confirm = {
  turnKey: 'video-test',
  projectId: 'project',
  expectedVersion: 1,
  profileKey: 'vision',
  visionModel: { modelId: 'fixture', configVersion: 4 },
}
type Fixture = ReturnType<typeof inspection>['input']
function mediaSource(input: Fixture) {
  const scope = { userId: 'actor', ownerNamespace: 'ns_test', workspaceId: 'ws', workbench: 'ic' as const }
  const grant = { id: 'video-grant', status: 'active', allowedTools: [name], allowedNodeIds: ['clip'] }
  const canvas = {
    id: 'canvas',
    version: 1,
    document: {
      nodes: [
        {
          id: 'clip',
          type: 'video',
          metadata: {
            storageKey: 'video',
            status: 'success',
            assetReference: { assetId: 'a', versionId: 'source' },
          },
        },
      ],
      media: [{ storageKey: 'video', mimeType: 'video/mp4', sha256: input.source.sha256, bytes: 123 }],
    },
  }
  const source = { status: 'active', id: 'a', projectId: 'project' }
  const assetStore = {
    assetById: () => source,
    referenceFor: () => null,
    versionLinksForAsset: () => [
      { platformVersionId: 'source', sha256: input.source.sha256, byteSize: 123, contentType: 'video/mp4' },
    ],
  }

  return { scope, grant, canvas, source, assetStore }
}
function visionProfile() {
  return {
    ...confirm.visionModel,
    profileKey: 'vision',
    purpose: 'text.generate',
    available: true,
    provider: 'synthetic',
    authorization: { state: 'active', authorized: true, expiresAt: null },
    capabilities: ['text.generate', 'vision.analyze'],
  }
}
function assistantStore(
  fixture: ReturnType<typeof mediaSource>,
  question: typeof args,
  profile: ReturnType<typeof visionProfile>,
) {
  const { scope, grant, canvas } = fixture
  const invocation = { ...profile, profileKey: 'chat', status: 'succeeded', invocationId: 'initial' }
  const original = {
    fingerprint: 'original',
    conversation: {
      grantId: grant.id,
      previousId: null,
      messages: [{ role: 'user', content: '问题' }, { role: 'tool' }],
    },
    body: { canvasVersion: 1, invocation, toolResults: [proposal(question)] },
  }
  const receipts = new Map<string, unknown>([[turnId(scope, canvas.id, confirm.turnKey), original]])
  const store = {
    getGrant: () => grant,
    readTurn: ({ id }: { id: string }) => receipts.get(id),
    beginTurn: () => 'initial',
    appendAudit: () => {},
    finishTurn: (row: Record<string, unknown>) => {
      const receipt = { ...row, body: row.response }
      receipts.set(String(row.id), receipt)
      return receipt
    },
  }

  return store
}
function model(t: TestContext, input: Fixture, profile: ReturnType<typeof visionProfile>) {
  const uploads: number[] = []
  const download = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (init?.method !== 'PUT') return download(url, init)
    uploads.push((init.body as Uint8Array).byteLength)
    return new Response(null, { status: 200 })
  })
  const assets = {
    ...input.assets,
    completeWrite: async (...params: Parameters<typeof input.assets.completeWrite>) => {
      const { version } = await input.assets.completeWrite(...params)
      return {
        version: {
          ...version,
          contentType: 'image/jpeg',
          byteSize: uploads.at(-1),
          versionId: 'frame-' + uploads.length,
        },
      }
    },
  }
  const calls: Record<string, unknown>[] = []
  const client = {
    listCapabilities: async () => [profile],
    lookupInvocation: async () => {
      throw new AccessError('MODEL_INVOCATION_NOT_FOUND', 'missing', 404, 'missing')
    },
    submitInvocation: async (_: unknown, request: Record<string, unknown>) => {
      calls.push(request)
      return {
        invocation: {
          ...profile,
          invocationId: 'vision-' + calls.length,
          status: 'succeeded',
          output: { text: '{"text":"合成字幕"}' },
        },
      }
    },
  }
  const gateway = { forAssets: () => assets, forModel: () => client }

  return { uploads, calls, client, gateway }
}
function session(t: TestContext, question = args) {
  const { input, jobs } = inspection(t, '', 4000)

  const fixture = mediaSource(input)
  const { scope, grant, canvas, source, assetStore } = fixture
  const profile = visionProfile()
  const store = assistantStore(fixture, question, profile)
  const { uploads, calls, client, gateway } = model(t, input, profile)
  const ctx = {
    scope,
    route: {},
    canvas,
    store,
    workbench: { authorizeProjectScope: () => scope },
    services: {
      assets: { store: () => assetStore },
      gateway,
      inspection: () => input,
      openCanvas: async () => canvas,
      workbench: { authorizeProjectScope: () => scope },
    },
  }
  return {
    jobs,
    uploads,
    calls,
    grant,
    profile,
    canvas,
    input,
    source,
    client,
    request: (body: unknown = confirm, action: 'confirm' | 'reject' | 'history' = 'confirm') =>
      mediaRequest(ctx as unknown as Parameters<typeof mediaRequest>[0], body, action),
  }
}
test('确认后按源时钟抽取指定区间，仅送唯一帧，按原单重开', async (t) => {
  const s = session(t)
  assert.equal(s.jobs.length, 0)
  const response = await s.request()
  assert.equal(response.status, 200)
  assert.deepEqual(
    s.jobs.map((j) => [j.output.startMs, j.output.endMs, j.output.minIntervalMs]),
    [[4000, 6000, 500]],
  )
  assert.deepEqual(s.uploads, [5, 5])
  assert.equal(s.calls.length, 1)
  assert.deepEqual(s.calls[0]?.expectedModel, confirm.visionModel)
  assert.match(JSON.stringify(s.calls[0]?.input), /字幕有何变化/)
  assert.match(JSON.stringify(s.calls[0]?.input), /1040/)
  const result: unknown = Reflect.get(response.body, 'result')
  assert.ok(isRecord(result))
  assert.equal(result.status, 'succeeded')
  assert.equal(result.repeatedFrames, 2)
  assert.equal(result.sentFrames, 2)
  assert.ok(Array.isArray(result.observed))
  const first: unknown = result.observed[0]
  assert.ok(isRecord(first))
  assert.equal(first.text, '合成字幕')
  assert.equal(first.invocationId, 'vision-1')
  assert.doesNotMatch(JSON.stringify(result), /https?:|base64/)
  await s.request()
  const history = await s.request(
    { turnKey: confirm.turnKey, grantId: s.grant.id, profileKey: 'chat' },
    'history',
  )
  assert.match(JSON.stringify(history.body), /合成字幕/)
  assert.equal(s.jobs.length, 1)
  assert.equal(s.calls.length, 1)
})
test('视频分析授权不能省略节点', () => {
  assert.equal(parseCreateGrantBody({ allowedTools: [name], videoAnalysisVersion: 1 }).ok, false)
})
for (const change of ['撤权', '画布', '档案', '素材']) {
  test(change + '变化发生在采样查单后，禁止提交采样与视觉', async (t) => {
    const s = session(t)
    const lookup = s.input.media.lookupJobFrameSample
    s.input.media.lookupJobFrameSample = async (request) => {
      if (change === '撤权') s.grant.status = 'revoked'
      if (change === '画布') s.canvas.version++
      if (change === '档案') s.profile.configVersion++
      if (change === '素材') s.source.status = 'deleted'
      return lookup(request)
    }
    await assert.rejects(s.request())
    assert.equal(s.jobs.length + s.uploads.length + s.calls.length, 0)
  })
}
test('双击同一确认仅提交一次，视觉响应丢失按原键查回', async (t) => {
  const s = session(t)
  const submit = s.client.submitInvocation
  let saved: unknown
  let original: unknown
  Object.assign(s.client, {
    lookupInvocation: async (_: unknown, key: string) => {
      if (!saved) throw new AccessError('MODEL_INVOCATION_NOT_FOUND', 'missing', 404, 'missing')
      assert.equal(key, original)
      return saved
    },
  })
  s.client.submitInvocation = async (actor, request) => {
    original = request.idempotencyKey
    saved = (await submit(actor, request)).invocation
    throw new AccessError('PLATFORM_UNAVAILABLE', 'timeout', 503, 'timeout')
  }
  const [first, next] = await Promise.all([s.request(), s.request()])
  assert.deepEqual(first, next)
  assert.match(JSON.stringify(first.body), /合成字幕/)
  assert.equal(s.calls.length, 1)
  assert.equal(s.jobs.length, 1)
})
test('补查须本人选择，仅补查窗内一次且遵守单批上限', async (t) => {
  const s = session(t)
  const submit = s.client.submitInvocation
  s.client.submitInvocation = async (actor, request) => {
    const result = await submit(actor, request)
    result.invocation.output.text = JSON.stringify({
      text: '字幕',
      reviews: [
        { startMs: 0, endMs: 1000 },
        { startMs: 1000, endMs: 2000 },
      ],
    })
    return result
  }
  await s.request({ ...confirm, visionModel: { ...confirm.visionModel, review: true } })
  assert.deepEqual(
    s.jobs.map((j) => [j.output.startMs, j.output.endMs, j.output.minIntervalMs, j.output.maxFrames]),
    [
      [4000, 6000, 500, 8],
      [4000, 5000, 250, 8],
    ],
  )
})
test('精细第二批失败保留第一批观察', async (t) => {
  const s = session(t, { ...args, endMs: 6000 })
  const media = s.input.media
  const probe = media.probeMediaV3
  media.probeMediaV3 = async (request) => {
    const result = await probe(request)
    if (result.kind === 'found') Object.assign(result.value, { durationPts: 6000 })
    return result
  }
  const get = media.getExecutionV31
  media.getExecutionV31 = async (...request) => {
    const result = await get(...request)
    if (result.kind === 'found' && result.execution.output)
      Object.assign(result.execution.output, { durationPts: 6000 })
    return result
  }
  const submit = media.submitJobFrameSample
  media.submitJobFrameSample = async (request) => {
    if (request.output.startMs === 8000) throw Error('synthetic')
    return submit(request)
  }
  const response = await s.request()
  assert.match(JSON.stringify(response.body), /video_analysis_partial/)
  assert.match(JSON.stringify(response.body), /合成字幕/)
  assert.equal(s.calls.length, 1)
})
test('普通采样保留抽帧执行及计量号，默认不补查', async (t) => {
  const s = session(t, { ...args, detailed: false })
  const submit = s.client.submitInvocation
  s.client.submitInvocation = async (actor, request) => {
    const result = await submit(actor, request)
    result.invocation.output.text = JSON.stringify({ text: '字幕', reviews: [{ startMs: 0, endMs: 1000 }] })
    return result
  }
  const response = await s.request()
  assert.deepEqual(
    s.jobs.map((j) => j.output.minIntervalMs),
    [1000],
  )
  assert.match(JSON.stringify(response.body), /"executionId":"exec"/)
  assert.match(JSON.stringify(response.body), /"usageId":"usage"/)
})
test('帧包返回期间撤权不上传也不送模型', async (t) => {
  const s = session(t)
  const get = s.input.media.getExecutionV31
  s.input.media.getExecutionV31 = async (...args) => {
    s.grant.status = 'revoked'
    return get(...args)
  }
  await assert.rejects(s.request())
  assert.equal(s.jobs.length, 1)
  assert.equal(s.uploads.length + s.calls.length, 0)
})
test('模型状态待定，重试只按已有采样与视觉调用查回', async (t) => {
  const s = session(t)
  const submit = s.client.submitInvocation
  s.client.submitInvocation = async (actor, request) => {
    const result = await submit(actor, request)
    Object.assign(s.client, { lookupInvocation: async () => result.invocation })
    return { invocation: { ...result.invocation, status: 'running' } }
  }
  const before = await s.request()
  assert.equal(before.status, 202)
  const media = s.input.media
  const get = media.getExecutionV31
  Object.assign(media, {
    lookupJobFrameSample: async () =>
      get('exec', { actorId: 'actor', ownerNamespace: 'ns_test', traceId: 'trace' }, 'test'),
  })
  const after = await s.request()
  assert.match(JSON.stringify(after.body), /合成字幕/)
  assert.equal(s.jobs.length, 1)
  assert.equal(s.calls.length, 1)
  assert.equal(s.uploads.length, 2)
})
test('抽帧授权不满足 MP-003 HTTPS 契约时零派发', async (t) => {
  const s = session(t)
  const create = s.input.assets.createWriteGrant
  s.input.assets.createWriteGrant = async (...args) => ({
    ...(await create(...args)),
    url: 'http://127.0.0.1/invalid',
  })
  const response = await s.request()
  assert.equal(s.jobs.length + s.uploads.length + s.calls.length, 0)
  assert.match(JSON.stringify(response.body), /failed/)
})
