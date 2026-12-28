import assert from 'node:assert/strict'
import { test } from 'node:test'

const { runVision } = (await import(
  new URL('../../dist/reference-proposals/vision-sessions.js', import.meta.url).href
)) as {
  runVision(
    this: void,
    services: unknown,
    actor: unknown,
    body: unknown,
  ): Promise<{ status: number; body: unknown }>
}
const { ReferenceModelService } = (await import(
  new URL('../../dist/reference-model.service.js', import.meta.url).href
)) as {
  ReferenceModelService: new (gateway: unknown) => unknown
}
const actor = { workspaceId: 'w', ownerNamespace: 'n', workbench: 'cy', projectId: 'p', userId: 'u' }
const video = { assetId: 'video', versionId: 'v' }
const reference = { assetId: 'reference', versionId: 'r', startSeconds: 1, endSeconds: 6 }
const project = {
  taskId: 'eda_flow',
  version: '3',
  frames: 300,
  fps: 30,
  width: 640,
  height: 360,
  script: '合成',
  captions: [],
  seen: [],
  options: [],
}
const body = { command: 'start', profileKey: 'vision', idempotencyKey: 'order', video, reference, project }
const digest = 'a'.repeat(64)
function link(id: string) {
  return {
    id,
    platformVersionId: id,
    assetId: id === 'v' ? 'video' : 'reference',
    contentType: 'video/mp4',
    sha256: digest,
    byteSize: 100,
  }
}
function artifact(name: string, flowVersion: number) {
  return {
    renderId: name,
    outputVersionId: 'av_' + name,
    outputBytes: 100,
    outputSha256: digest,
    fileName: name + '.mp4',
    verification: { ok: true, failures: [] },
    actorUserId: 'u',
    snapshotDigest: 'animation',
    screenshotSnapshotDigest: 'locked',
    flowVersion,
    approvalId: flowVersion === 2 ? 'approved' : null,
    approvedByUserId: flowVersion === 2 ? 'u' : null,
  }
}
function edition() {
  const approval = {
    status: 'active',
    decision: 'approved',
    actorUserId: 'u',
    sampleRenderId: 'sample',
    sampleOutputSha256: digest,
    snapshotDigest: 'locked',
  }
  const binding = {
    original: { ...video, referenceId: 'ref', sha256: digest, byteSize: 100 },
    referenceSource: { ...reference, sha256: digest },
    referenceInterval: reference,
    animationSnapshotDigest: 'animation',
  }
  return {
    id: 'eda_flow',
    scope: actor,
    createdByUserId: 'u',
    stage: 'final',
    version: 3,
    state: {
      binding,
      screenshotSnapshot: { digest: 'locked', approvedVersion: 1, binding },
      approvals: [
        { ...approval, stage: 'screenshots', version: 1 },
        { ...approval, stage: 'sample', id: 'approved', version: 2 },
      ],
      sample: artifact('sample', 1),
      final: artifact('final', 2),
    },
  }
}
const probe = {
  rotation: 0,
  width: 640,
  height: 360,
  codedWidth: 640,
  codedHeight: 360,
  firstPts: 0,
  durationPts: 1000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 100,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
}
const motion = { path: '由左至右', easing: '渐慢停留', transition: '渐隐淡出', adaptation: '对应公园段' }
const analysis = {
  composition: '居中半身',
  typography: '粗黑标题',
  palette: '黑白配色',
  material: '纸张纹理',
  motions: [
    { from: 1, to: 1.2, ...motion },
    { from: 3, to: 3.4, ...motion },
  ],
}
function call(asset: string, seconds = [1]) {
  return { name: 'shotcraft_video_frames', arguments: { asset, seconds } }
}
function stageContext(flow: ReturnType<typeof edition>) {
  const assets = {
    assetById: (id: string) => ({ id, status: 'active', projectId: 'p' }),
    versionLinkByPlatformId: link,
    versionLinksForAsset: (id: string) => [link(id === 'video' ? 'v' : 'r')],
    referenceFor: () => ({ id: 'ref', state: 'active', platformVersionId: 'v', versionLinkId: 'v' }),
  }
  let record: unknown = null
  const store = {
    findAnalysisByRequestKey: () => record,
    createAnalysis: (row: unknown) => {
      record = row
    },
    replaceVision: (row: unknown) => {
      record = row
      return true
    },
  }
  return {
    store: () => store,
    assetStore: () => assets,
    approvalStore: () => ({ findFlow: () => flow, listFlows: () => [flow] }),
  }
}
const draft = {
  command: 'start',
  video,
  reference,
  profileKey: 'vision',
  idempotencyKey: 'web-stage',
  draft: { ack: true, script: '合成', configVersion: 1, parentId: null },
}
function responseFor(round: number, batch: ReturnType<typeof call>[], protocol?: 'native' | 'json') {
  if (round === 1) {
    if (!protocol) return { toolCalls: batch }
    const structured = { frameCalls: batch }
    return { structured, text: JSON.stringify(structured) }
  }
  if (round === 2) return { toolCalls: [call('reference', [1, 1.2, 1.4]), call('reference', [3, 3.2, 3.4])] }
  return { structured: analysis }
}

function capturePlatform(captures: string[]) {
  return {
    probe: () => probe,
    extractFrame(
      _actor: unknown,
      source: ReturnType<typeof link>,
      _probe: unknown,
      plan: { selection: { point: unknown } },
    ) {
      captures.push(source.platformVersionId)
      return {
        actual: plan.selection.point,
        versionId: 'av_frame_' + captures.length,
        output: { sha256: digest, contentType: 'image/jpeg' },
      }
    },
  }
}

function setup(
  batch: ReturnType<typeof call>[],
  change?: (flow: ReturnType<typeof edition>) => void,
  protocol?: 'native' | 'json',
) {
  const flow = edition()
  const captures: string[] = [],
    orders: string[] = []
  const cancelledRounds = new Set<number>()
  const replies = new Map<number, unknown>()
  const client = {
    async listCapabilities() {
      return [
        {
          profileKey: 'vision',
          configVersion: 1,
          available: true,
          chatModes: protocol && { nativeTools: protocol === 'native' },
          capabilities: ['text.generate', 'vision.analyze'],
        },
      ]
    },
    async submitInvocation(_caller: unknown, request: unknown) {
      orders.push(JSON.stringify(request))
      if (orders.length === 1) change?.(flow)
      const output = replies.get(orders.length) ?? responseFor(orders.length, batch, protocol)
      return {
        replayed: false,
        invocation: {
          invocationId: String(orders.length),
          status: 'succeeded',
          cancelRequested: cancelledRounds.has(orders.length),
          output,
        },
      }
    },
  }
  const context = stageContext(flow)
  const platform = capturePlatform(captures)
  const model = new ReferenceModelService({ forModel: () => client })
  return {
    captures,
    orders,
    cancelledRounds,
    replies,
    flow,
    send: (web = false) => runVision({ context, model, platform }, actor, web ? draft : body),
  }
}
test('CY-005 同审批版本的样片、成片和成果别名读取准确版本，不向模型传平台地址', async () => {
  const s = setup(['preview', 'final', 'out/sample.mp4', 'out/final.mp4'].map((name) => call(name)))
  assert.equal((await s.send()).status, 200)
  assert.deepEqual(s.captures.slice(8, 12), ['av_sample', 'av_final', 'av_sample', 'av_final'])
  assert.equal(s.orders.length, 3)
  assert.match(s.orders[0]!, /out\/sample\.mp4/)
  const aliases = ['video', 'reference', 'preview', 'out/sample.mp4', 'final', 'out/final.mp4']
  for (const order of s.orders) {
    const { input } = JSON.parse(order) as {
      input: { tools: { description: string; parameters: { properties: { asset: unknown } } }[] }
    }
    assert.equal(input.tools.length, 1)
    const tool = input.tools[0]!
    assert.equal(
      tool.description,
      '提取任务片源的真实画面。仅启用视觉输入时可用。asset 仅限 ' + aliases.join('、') + '。',
    )
    assert.deepEqual(tool.parameters.properties.asset, { type: 'string', enum: aliases })
  }
  assert.doesNotMatch(
    s.orders.join(''),
    /av_sample|av_final|shotcraft_submit_edit|shotcraft_style_reference|直接修改绑定/,
  )
})
test('CY-005 整批预检拒绝未知别名、越界或失效阶段，拒绝后零补帧、零续单', async () => {
  for (const bad of [
    call('out/../final.mp4'),
    call('out/old.mp4'),
    call('video', [10]),
    call('final', [10]),
    call('reference', [6]),
    call('reference', [5.9999]),
  ]) {
    const s = setup([call('video'), bad])
    await assert.rejects(s.send(), { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
    assert.equal(s.captures.length, 8)
    assert.equal(s.orders.length, 1)
  }
  for (const change of [
    (f: ReturnType<typeof edition>) => f.version++,
    (f: ReturnType<typeof edition>) => {
      f.state.approvals[1]!.status = 'revoked'
    },
  ]) {
    const s = setup([call('preview')], change)
    await assert.rejects(s.send(), { code: 'CY_REFERENCE_ASSET_VERSION_UNAVAILABLE' })
    assert.equal(s.captures.length, 8)
    assert.equal(s.orders.length, 1)
  }
})
test('CY-005 拒绝过期或其他项目的审批版本，首次取帧前即停止', async () => {
  for (const change of [
    (f: ReturnType<typeof edition>) => f.version++,
    (f: ReturnType<typeof edition>) => {
      f.scope = { ...actor, projectId: 'other' }
    },
    (f: ReturnType<typeof edition>) => {
      f.state.final.approvalId = 'other'
    },
  ]) {
    const s = setup([call('final')])
    change(s.flow)
    await assert.rejects(s.send(), { code: 'CY_REFERENCE_ASSET_VERSION_UNAVAILABLE' })
    assert.deepEqual([s.captures.length, s.orders.length], [0, 0])
  }
})

test('CY-005 网页原单重开只复用同一阶段，成果换版不重发也不取帧', async () => {
  const s = setup([call('final')])
  assert.equal((await s.send(true)).status, 201)
  assert.equal(s.captures[8], 'av_final')
  assert.equal((await s.send(true)).status, 200)
  s.flow.state.final.outputVersionId = 'av_replaced'
  await assert.rejects(s.send(true), { code: 'CY_REFERENCE_ASSET_VERSION_UNAVAILABLE' })
  assert.deepEqual([s.orders.length, s.captures.length], [3, 15])
})

test('CY-005 样片阶段只发布本版样片别名，禁止提前读取成片', async () => {
  for (const asset of ['preview', 'out/sample.mp4', 'final', 'out/final.mp4']) {
    const s = setup([call(asset)])
    s.flow.stage = 'sample'
    s.flow.version = 2
    s.flow.state.approvals.pop()
    Object.assign(s.flow.state, { final: null })
    if (asset.includes('final')) {
      await assert.rejects(s.send(true), { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
      assert.deepEqual([s.orders.length, s.captures.length], [1, 8])
    } else {
      assert.equal((await s.send(true)).status, 201)
      assert.equal(s.captures[8], 'av_sample')
    }
    assert.doesNotMatch(s.orders[0]!, /final/)
  }
})

test('CY-005 即使档案支持原生工具，普通 JSON 回执也不能读取审批成果', async () => {
  for (const protocol of ['json', 'native'] as const) {
    for (const asset of ['preview', 'final', 'out/sample.mp4', 'out/final.mp4']) {
      const s = setup([call('reference'), call(asset)], undefined, protocol)
      await assert.rejects(s.send(), { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
      assert.deepEqual([s.orders.length, s.captures.length], [1, 8])
      if (protocol === 'json') assert.doesNotMatch(s.orders[0]!, /preview|final|out\//)
    }
  }
})

test('CY-005 取消后到达的成功回执不得继续取帧、续单或交付研究', async (t) => {
  for (const [round, frames] of [
    [1, 8],
    [2, 9],
    [3, 15],
  ] as const) {
    await t.test('第' + round + '轮停止', async () => {
      const s = setup([call('preview')])
      s.cancelledRounds.add(round)
      await assert.rejects(s.send(), { code: 'CY_REFERENCE_MODEL_FAILED' })
      assert.equal(s.orders.length, round)
      assert.equal(s.captures.length, frames)
    })
  }
})

function frameReply(structured: unknown) {
  return { structured, text: JSON.stringify(structured) }
}

test('CY-005 双片 JSON 研究按实际帧完成，重开不重复取帧或送单', async () => {
  const s = setup([call('video')], undefined, 'json')
  const frameCalls = [call('reference', [1, 1.2, 1.4]), call('reference', [3, 3.2, 3.4])]
  s.replies.set(2, frameReply({ frameCalls }))
  s.replies.set(3, frameReply({ frameCalls: [], report: analysis }))
  const created = await s.send(true)
  const reopened = await s.send(true)
  const session = { analysis, referenceTimes: [1, 1.2, 1.4, 3, 3.2, 3.4], invocationIds: ['1', '2', '3'] }
  assert.partialDeepStrictEqual(created, { status: 201, body: { session, replayed: false } })
  assert.partialDeepStrictEqual(reopened, { status: 200, body: { session, replayed: true } })
  assert.deepEqual([s.orders.length, s.captures.length], [3, 15])
  assert.doesNotMatch(s.orders.join(''), /preview|final|out\//u)
  assert.deepEqual(s.captures.slice(8), ['v', ...Array<string>(6).fill('r')])
})

test('CY-005 混用取帧协议、正文不符或提前夹带报告均不得取新帧或续单', async () => {
  const frameCalls = [call('reference', [1, 1.2, 1.4])]
  const valid = frameReply({ frameCalls })
  for (const reply of [
    { ...valid, toolCalls: [call('preview')] },
    { ...valid, text: JSON.stringify({ frameCalls: [call('final')] }) },
    frameReply({ frameCalls, report: analysis }),
    frameReply({ frameCalls: [], report: analysis }),
  ]) {
    const s = setup([], undefined, 'json')
    s.replies.set(1, reply)
    await assert.rejects(s.send(), { code: 'CY_REFERENCE_MODEL_OUTPUT_INVALID' })
    assert.deepEqual([s.orders.length, s.captures.length], [1, 8])
  }
})

test('CY-005 审批单非本人或素材版本不符时，显式绑定在首次取帧前拒绝', async () => {
  for (const mutate of [
    (flow: ReturnType<typeof edition>) => {
      flow.createdByUserId = 'other'
    },
    (flow: ReturnType<typeof edition>) => {
      flow.state.binding.original.versionId = 'old'
    },
    (flow: ReturnType<typeof edition>) => {
      flow.state.binding.referenceSource.versionId = 'old'
    },
    (flow: ReturnType<typeof edition>) => {
      flow.state.binding.referenceInterval = { ...reference, endSeconds: 5 }
    },
  ]) {
    const s = setup([call('final')])
    mutate(s.flow)
    await assert.rejects(s.send(), { code: 'CY_REFERENCE_ASSET_VERSION_UNAVAILABLE' })
    assert.deepEqual([s.orders, s.captures], [[], []])
  }
})
