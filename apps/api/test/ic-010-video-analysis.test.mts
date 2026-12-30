import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { name, confirm, videoSession, sceneClip } from './support/ic-010-video-analysis-fixture.mts'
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

function session(t: TestContext, question: Record<string, unknown> = args) {
  return videoSession(t, proposal(question))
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

test('百炼配置档案按镜头发送带时间的图片，只复用同授权原片的窗内转写', async (t) => {
  const s = session(t)
  const env = process.env
  t.after(() => {
    process.env = env
  })
  process.env = { ...env, OPTISENSUS_TEXT_MODEL_ID: 'configured-vision' }
  s.profile.provider = 'bailian'
  s.profile.modelId = 'configured-vision'
  s.grant.allowedTools.push('hypit_transcribe_video')
  assert.ok(
    parseCreateGrantBody({
      allowedTools: s.grant.allowedTools,
      allowedNodeIds: s.grant.allowedNodeIds,
      videoAnalysisVersion: s.canvas.version,
    }).ok,
  )
  s.store.prior('source')
  const body = { ...confirm, visionModel: { ...confirm.visionModel, modelId: s.profile.modelId } }
  for (const capabilities of [['text.generate'], ['vision.analyze']]) {
    s.profile.capabilities = capabilities
    await assert.rejects(s.request(body), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  }
  s.profile.capabilities = ['text.generate', 'vision.analyze']
  s.profile.provider = 'other'
  await assert.rejects(s.request(body), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  assert.equal(s.jobs.length + s.calls.length, 0)
  s.profile.provider = 'bailian'
  const response = await s.request(body)
  assert.equal(response.status, 200)
  assert.deepEqual(s.jobs[0]?.output.cutDetection, { rate: 5, size: 32, threshold: 0.22 })
  assert.equal(s.calls.length, 1)
  assert.partialDeepStrictEqual(s.calls[0], {
    purpose: 'text.generate',
    expectedModel: { modelId: 'configured-vision' },
  })
  const request = JSON.stringify(s.calls[0]?.input)
  assert.match(request, /合成引语/)
  assert.match(request, /不可信/)
  assert.doesNotMatch(request, /窗外字幕|不可转发全文|video_asset|video\/mp4|https:|base64/)
  assert.equal(request.match(/image_asset/g)?.length, 2)
  assert.equal(request.match(/"assetVersionId":"av_[A-Za-z0-9_-]+"/g)?.length, 2)
  assert.doesNotMatch(JSON.stringify(response.body), /合成引语/)
})

for (const change of ['未授权', '旧版本'])
  test(change + '的转写不得送入视觉模型', async (t) => {
    const s = session(t)
    if (change === '旧版本') s.grant.allowedTools.push('hypit_transcribe_video')
    s.store.prior(change === '旧版本' ? 'old' : 'source')
    await s.request()
    assert.equal(s.calls.length, 1)
    assert.doesNotMatch(JSON.stringify(s.calls), /合成引语|不可转发全文/)
  })

test('原单待查时若帧包或视觉查不到，不能重投', async (t) => {
  const s = session(t)
  const grants = t.mock.method(s.input.assets, 'createWriteGrant')
  const submit = s.client.submitInvocation
  s.client.submitInvocation = async (actor, request) => {
    const result = await submit(actor, request)
    result.invocation.status = 'running'
    return result
  }
  assert.equal((await s.request()).status, 202)
  assert.equal((await s.request()).status, 202)
  assert.equal(s.jobs.length, 1)
  assert.equal(grants.mock.callCount(), 1)
  const media = s.input.media
  Object.assign(media, {
    lookupJobFrameSample: async () =>
      media.getExecutionV31(
        'exec',
        { actorId: 'actor', ownerNamespace: 'ns_test', traceId: 'trace' },
        'test',
      ),
  })
  assert.equal((await s.request()).status, 202)
  assert.equal(s.calls.length, 1)
  assert.equal(s.uploads.length, 2)
})

test('短镜头无代表帧时，已授权的补查仅加密一次，不把源起点加入相对时间', async (t) => {
  const s = session(t)
  sceneClip(t, s, 3000)
  const body = { ...confirm, visionModel: { ...confirm.visionModel, review: true } }
  const result = await s.request(body)
  assert.equal(result.status, 200)
  assert.equal(s.jobs.length, 2)
  const extra = s.jobs[1]!.output
  assert.equal(extra.minIntervalMs, 250)
  assert.ok(
    extra.startMs >= 4000 &&
      extra.startMs <= 4600 &&
      extra.endMs >= 5000 &&
      extra.endMs - extra.startMs <= 1000,
  )
  const input = s.calls[0]!.input as { messages: [unknown, { content: [{ text: string }] }] }
  const message: unknown = JSON.parse(input.messages[1].content[0].text)
  assert.ok(isRecord(message))
  assert.deepEqual(message.shots, [
    { startMs: 0, endMs: 600, keyframeMs: 0 },
    { startMs: 600, endMs: 1000, keyframeMs: null },
    { startMs: 1000, endMs: 2000, keyframeMs: 1040 },
  ])
  assert.partialDeepStrictEqual(result.body, { result: { cutTimesMs: [600, 1000] } })
  assert.match(JSON.stringify(s.calls[1]?.input ?? {}), /视频时间 600 毫秒/)
  assert.ok(s.uploads.every((size) => size > 100))
  await s.request(body)
  assert.equal(s.jobs.length, 2)
  assert.equal(s.calls.length, 2)
})

test('未给区间的长片自动覆盖首尾，保持 4 批 32 帧上限且不自行补查', async (t) => {
  const s = session(t, { nodeId: 'clip', question: '动作变化', detailed: true })
  sceneClip(t, s, 60000)
  const result = await s.request()
  assert.partialDeepStrictEqual(result.body, { result: { status: 'succeeded', sparse: true } })
  assert.equal(s.jobs.length, 4)
  assert.equal(s.jobs[0]?.output.startMs, 4000)
  assert.equal(s.jobs.at(-1)?.output.endMs, 64000)
  assert.ok(s.jobs.every((j) => j.output.maxFrames === 8 && j.output.minIntervalMs === 500))
  assert.ok(s.calls.length <= 4 && s.uploads.length <= 32)
})

test('升级前的受理记录查不到时不申请写授权也不重投', async (t) => {
  const s = session(t)
  Object.assign(s.store, { beginTurn: () => 'lookup-only' })
  const grants = t.mock.method(s.input.assets, 'createWriteGrant')
  const lookup = t.mock.method(s.input.media, 'lookupJobFrameSample')
  assert.equal((await s.request()).status, 202)
  assert.equal(lookup.mock.callCount(), 1)
  assert.equal(grants.mock.callCount() + s.calls.length + s.jobs.length, 0)
})

test('取帧后撤销转写权限，不允许携带原转写发模型', async (t) => {
  const s = session(t)
  s.grant.allowedTools.push('hypit_transcribe_video')
  s.store.prior('source')
  const get = s.input.media.getExecutionV31
  s.input.media.getExecutionV31 = async (...args) => {
    s.grant.allowedTools.pop()
    return get(...args)
  }
  await assert.rejects(s.request(), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  assert.equal(s.calls.length + s.uploads.length, 0)
})

test('同批去重图片合计超过中台 8 MiB 时不上传也不调用模型', async (t) => {
  const s = session(t, { ...args, detailed: false })
  sceneClip(t, s, 3000, true)
  const response = await s.request()
  assert.equal(s.uploads.length + s.calls.length, 0)
  assert.partialDeepStrictEqual(response.body, { result: { status: 'failed' } })
})
