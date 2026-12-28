import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { sha256Hex, syntheticPng, uploadNewAsset } from './support/assets-http-flow.mts'
import { parsePreviewSeconds } from '../src/mp-003-preview.ts'
import { compareRational } from '../src/remake-rational.ts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { ReferenceScenario } from './support/reference-http-flow.mts'
import {
  bodyOf,
  createReferenceScenario,
  frameSubmissions,
  probeSubmissions,
  referenceContext,
  referenceRequest,
} from './support/reference-http-flow.mts'
import {
  activateProposal,
  analysisOf,
  assertError,
  createAnalysis,
  createLayoutProposal,
  getOverview,
  patchProposal,
  type AnalysisView,
  type FrameView,
  type Overview,
  type ProposalView,
} from './support/reference-http-asserts.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'reference',
    label: '参考片研究 API',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  ctx = referenceContext(env)
})

after(async () => {
  await env?.stop()
})

function assertLayoutCatalog(initial: Overview): void {
  assert.equal(initial.state.kind, 'no-reference')
  assert.equal(initial.state.activeProposalId, null)
  assert.deepEqual(
    initial.layouts.map((item) => item.key),
    ['atlas-route', 'index-board', 'stage-dark'],
  )
  assert.equal(new Set(initial.layouts.map((item) => item.family)).size, 3)
  assert.equal(initial.proposals.length, 0)
}

async function layoutReplayAndConflict(scenario: ReferenceScenario, created: ProposalView): Promise<void> {
  const replay = bodyOf<{ proposal: ProposalView; replayed: boolean }>(
    await referenceRequest(ctx, scenario, 'POST', '/layout-proposals', {
      layoutKey: 'index-board',
      requestKey: 'layout-1',
    }),
    200,
  )
  assert.equal(replay.replayed, true)
  assert.equal(replay.proposal.proposalId, created.proposalId)
  const conflict = await referenceRequest(ctx, scenario, 'POST', '/layout-proposals', {
    layoutKey: 'stage-dark',
    requestKey: 'layout-1',
  })
  assertError(conflict, 409, 'CY_REFERENCE_REQUEST_CONFLICT')
}

async function editLayoutProposal(scenario: ReferenceScenario, created: ProposalView): Promise<ProposalView> {
  const edited = await patchProposal(ctx, scenario, created.proposalId, {
    expectedRevision: 1,
    changes: { title: '人工改标题', palette: ['#112233', '#ffffff'] },
  })
  assert.equal(edited.revision, 2)
  assert.equal(edited.content.title, '人工改标题')
  assert.deepEqual(edited.content.palette, ['#112233', '#ffffff'])
  assert.equal(edited.originalContent.title, created.content.title)
  assert.equal(edited.history.length, 2)
  assert.equal(edited.history[1]?.revision, 2)
  assert.equal(edited.history[1]?.content.title, '人工改标题')
  assert.ok(edited.history[1]?.editedByUserId)
  const stale = await referenceRequest(ctx, scenario, 'PATCH', `/proposals/${created.proposalId}`, {
    expectedRevision: 1,
    changes: { title: '过期修订' },
  })
  assertError(stale, 409, 'CY_REFERENCE_PROPOSAL_CONFLICT')
  const invalid = await referenceRequest(ctx, scenario, 'PATCH', `/proposals/${created.proposalId}`, {
    expectedRevision: 2,
    changes: { citations: [{ frameIndex: 0, note: '排版不可引用关键帧' }] },
  })
  assertError(invalid, 422, 'CY_REFERENCE_PROPOSAL_INVALID')
  return edited
}

async function activateAndSwitchLayouts(scenario: ReferenceScenario, edited: ProposalView): Promise<void> {
  const activated = await activateProposal(ctx, scenario, edited.proposalId)
  assert.equal(activated.isActive, true)
  assert.equal(activated.matchesCurrentSource, true)
  assert.equal((await getOverview(ctx, scenario)).state.activeProposalId, edited.proposalId)
  const second = await createLayoutProposal(ctx, scenario, { layoutKey: 'stage-dark' })
  const switched = await activateProposal(ctx, scenario, second.proposalId)
  assert.equal(switched.isActive, true)
  const final = await getOverview(ctx, scenario)
  assert.equal(final.state.activeProposalId, second.proposalId)
  assert.equal(final.proposals.find((item) => item.proposalId === edited.proposalId)?.isActive, false)
  assert.equal(final.proposals.find((item) => item.proposalId === second.proposalId)?.isActive, true)
}

test('无参考片展示三套排版并可生成、编辑和启用排版提案', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'layouts1', 1)
  assertLayoutCatalog(await getOverview(ctx, scenario))
  const created = await createLayoutProposal(ctx, scenario, {
    layoutKey: 'index-board',
    requestKey: 'layout-1',
  })
  assert.equal(created.kind, 'layouts')
  assert.equal(created.source.kind, 'no-reference')
  assert.equal(created.content.layoutKey, 'index-board')
  assert.deepEqual(created.content.citations, [])
  assert.deepEqual(created.invocation, { status: 'not_invoked' })
  assert.equal(created.matchesCurrentSource, true)
  assert.equal(created.isActive, false)
  await layoutReplayAndConflict(scenario, created)
  const edited = await editLayoutProposal(scenario, created)
  await activateAndSwitchLayouts(scenario, edited)
})

function assertFrameShape(frame: FrameView, position: number, scenario: ReferenceFixture): void {
  assert.equal(frame.index, position)
  assert.equal(frame.fileName, `reference-keyframe-${position + 1}.jpg`)
  assert.match(frame.versionId, /^av_/u)
  assert.equal(frame.output.contentType, 'image/jpeg')
  assert.equal(frame.output.width, 640)
  assert.equal(frame.output.height, 360)
  assert.equal(frame.output.byteSize, scenario.frame.bytes.length)
  assert.equal(frame.output.sha256, scenario.frame.sha256)
  assert.equal(frame.actualSeconds, frame.pointSeconds)
  assert.equal(frame.playback.versionId, frame.versionId)
  assert.equal(frame.playback.method, 'GET')
  assert.equal(frame.playback.purpose, 'preview')
  assert.ok(frame.playback.url.startsWith('http://127.0.0.1:'))
  assert.ok(frame.playback.expiresAt.length > 0)
}

function assertFramesInInterval(frames: FrameView[]): void {
  const start = parsePreviewSeconds('0.5')!
  const end = parsePreviewSeconds('2')!
  for (const frame of frames) {
    const point = parsePreviewSeconds(frame.pointSeconds)!
    assert.ok(compareRational(point, start) >= 0)
    assert.ok(compareRational(point, end) < 0)
  }
}

type ReferenceFixture = Awaited<ReturnType<typeof createReferenceScenario>>

async function assertFrameReadable(frame: FrameView, expected: ReferenceFixture): Promise<void> {
  const bytes = await fetch(frame.playback.url)
  assert.equal(bytes.status, 200)
  assert.match(bytes.headers.get('content-type') ?? '', /^image\/jpeg/u)
  assert.equal(sha256Hex(Buffer.from(await bytes.arrayBuffer())), expected.frame.sha256)
}

async function assertAnalysisDetail(scenario: ReferenceScenario, analysis: AnalysisView): Promise<void> {
  const detail = analysisOf(await referenceRequest(ctx, scenario, 'GET', `/analyses/${analysis.analysisId}`))
  assert.deepEqual(
    detail.frames.map((frame) => frame.versionId),
    analysis.frames.map((frame) => frame.versionId),
  )
  const overview = await getOverview(ctx, scenario)
  assert.equal(overview.state.kind, 'reference')
  assert.equal(overview.state.bindingKey.length, 64)
  assert.equal(overview.analyses.length, 1)
  assert.equal(overview.analyses[0]?.analysisId, analysis.analysisId)
  assert.equal(overview.analyses[0]?.matchesCurrentSource, true)
}

test('有效区间提取四张关键帧并记录精确时间、来源和播放授权', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'analyze1', 2)
  const framesBefore = frameSubmissions(env)
  const analysis = await createAnalysis(ctx, scenario, {
    asset: scenario.asset,
    startSeconds: 0.5,
    endSeconds: 2,
    requestKey: 'ana-1',
  })
  assert.equal(analysis.frameCount, 4)
  assert.equal(analysis.frames.length, 4)
  assert.equal(analysis.matchesCurrentSource, true)
  assert.equal(analysis.source.assetId, scenario.asset.asset.id)
  assert.equal(analysis.source.versionId, scenario.asset.version.versionId)
  assert.equal(analysis.source.durationSeconds, '3')
  assert.ok(probeSubmissions(env) >= 1)
  assert.equal(frameSubmissions(env) - framesBefore, 4)
  for (const [position, frame] of analysis.frames.entries()) assertFrameShape(frame, position, scenario)
  assertFramesInInterval(analysis.frames)
  await assertFrameReadable(analysis.frames[0]!, scenario)
  await assertAnalysisDetail(scenario, analysis)
})

async function assertLocalInvalidIntervals(
  ctxValue: PermissionContext,
  scenario: ReferenceScenario,
): Promise<void> {
  const simulator = env.simulator!
  const requestsBefore = simulator.requests.length
  const probesBefore = probeSubmissions(env)
  const base = { assetId: scenario.asset.asset.id, versionId: scenario.asset.version.versionId }
  for (const [startSeconds, endSeconds, code] of [
    [-0.5, 1, 'CY_REFERENCE_INTERVAL_INVALID'],
    [1, 0.5, 'CY_REFERENCE_INTERVAL_INVALID'],
    [0, 0.3, 'CY_REFERENCE_INTERVAL_TOO_SHORT'],
  ] as const) {
    const response = await referenceRequest(ctxValue, scenario, 'POST', '/analyses', {
      ...base,
      startSeconds,
      endSeconds,
    })
    assertError(response, 422, code)
  }
  assert.equal(simulator.requests.length, requestsBefore)
  assert.equal(probeSubmissions(env), probesBefore)
}

async function assertOutOfRangeIntervals(
  ctxValue: PermissionContext,
  scenario: ReferenceScenario,
): Promise<void> {
  const framesBefore = frameSubmissions(env)
  for (const [startSeconds, endSeconds] of [
    [2.5, 3.5],
    [0, 3.2],
  ] as const) {
    const response = await referenceRequest(ctxValue, scenario, 'POST', '/analyses', {
      assetId: scenario.asset.asset.id,
      versionId: scenario.asset.version.versionId,
      startSeconds,
      endSeconds,
    })
    assertError(response, 422, 'CY_REFERENCE_INTERVAL_OUT_OF_RANGE')
  }
  assert.equal(frameSubmissions(env), framesBefore)
}

async function assertMalformedAndUnsupported(
  ctxValue: PermissionContext,
  scenario: ReferenceScenario,
): Promise<void> {
  const framesBefore = frameSubmissions(env)
  const malformed = await referenceRequest(ctxValue, scenario, 'POST', '/analyses', {
    assetId: scenario.asset.asset.id,
    versionId: scenario.asset.version.versionId,
    startSeconds: 0,
    endSeconds: 1,
    unexpected: true,
  })
  assertError(malformed, 400, 'CY_REFERENCE_INVALID_INPUT')
  const image = await uploadNewAsset(ctxValue, scenario.group, scenario.project, {
    fileName: 'still.png',
    contentType: 'image/png',
    bytes: syntheticPng(4, 32),
    name: '静态图片',
    category: 'image',
    purpose: 'source',
  })
  const unsupported = await referenceRequest(ctxValue, scenario, 'POST', '/analyses', {
    assetId: image.asset.id,
    versionId: image.version.versionId,
    startSeconds: 0,
    endSeconds: 1,
  })
  assertError(unsupported, 422, 'CY_REFERENCE_ASSET_UNSUPPORTED')
  assert.equal(frameSubmissions(env), framesBefore)
}

test('无效区间不探测取图也不生成分析或改变当前来源', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'invalid1', 3)
  await assertLocalInvalidIntervals(ctx, scenario)
  await assertOutOfRangeIntervals(ctx, scenario)
  await assertMalformedAndUnsupported(ctx, scenario)
  const overview = await getOverview(ctx, scenario)
  assert.equal(overview.state.kind, 'no-reference')
  assert.equal(overview.analyses.length, 0)
  assert.equal(overview.proposals.length, 0)
})

test('CY-LAYOUT-FRAME 模板指定帧按请求重放，修改保留历史并拒绝非法帧', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'layoutframe', 18)
  const create = (frame: unknown) =>
    referenceRequest(ctx, scenario, 'POST', '/layout-proposals', {
      layoutKey: 'index-board',
      requestKey: 'frame-1',
      frame,
    })
  const { proposal } = bodyOf<{ proposal: ProposalView }>(await create(0), 201)
  assert.equal(proposal.content.frame, 0)
  assertError(await create(7), 409, 'CY_REFERENCE_REQUEST_CONFLICT')
  const path = '/proposals/' + proposal.proposalId
  for (const frame of [-1, 1.5, '1', null, Number.MAX_SAFE_INTEGER + 1]) {
    assertError(await create(frame), 400, 'CY_REFERENCE_INVALID_INPUT')
    assertError(
      await referenceRequest(ctx, scenario, 'PATCH', path, {
        expectedRevision: 1,
        changes: { frame },
      }),
      400,
      'CY_REFERENCE_INVALID_INPUT',
    )
  }
  await patchProposal(ctx, scenario, proposal.proposalId, { expectedRevision: 1, changes: { frame: 7 } })
  const replay = bodyOf<{ proposal: ProposalView }>(await create(0), 200).proposal
  assert.equal(replay.content.frame, 7)
  assert.equal(replay.originalContent.frame, 0)
  assert.equal(replay.history[1]?.content.frame, 7)
})
