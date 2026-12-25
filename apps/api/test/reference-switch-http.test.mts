import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { UploadedAsset } from './support/assets-http-flow.mts'
import {
  createReferenceScenario,
  frameSubmissions,
  referenceContext,
  referenceRequest,
  seedStyleProfile,
  uploadReferenceVideo,
  type ReferenceScenario,
} from './support/reference-http-flow.mts'
import {
  activateProposal,
  analysisOf,
  assertError,
  createAnalysis,
  createReferenceProposal,
  getOverview,
  type AnalysisView,
  type ProposalView,
} from './support/reference-http-asserts.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'refswitch',
    label: '参考片换片 API',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  ctx = referenceContext(env)
})

after(async () => {
  await env?.stop()
})

async function prepareActivatedProposal(
  label: string,
  seed: number,
): Promise<{ scenario: ReferenceScenario; analysis: AnalysisView; proposal: ProposalView }> {
  const scenario = await createReferenceScenario(env, ctx, label, seed)
  seedStyleProfile(env, scenario.group, 'style-default', 'vendor-l-style-proposal-v1')
  const analysis = await createAnalysis(ctx, scenario, {
    asset: scenario.asset,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  const proposal = await createReferenceProposal(ctx, scenario, analysis.analysisId, {
    profileKey: 'style-default',
    idempotencyKey: 'prop-a',
  })
  const activated = await activateProposal(ctx, scenario, proposal.proposalId)
  assert.equal(activated.isActive, true)
  return { scenario, analysis, proposal }
}

async function assertStaleOverview(
  scenario: ReferenceScenario,
  oldAnalysis: AnalysisView,
  oldProposal: ProposalView,
): Promise<void> {
  const oldDetail = analysisOf(
    await referenceRequest(ctx, scenario, 'GET', `/analyses/${oldAnalysis.analysisId}`),
  )
  assert.equal(oldDetail.matchesCurrentSource, false)
  const overview = await getOverview(ctx, scenario)
  const oldView = overview.proposals.find((item) => item.proposalId === oldProposal.proposalId)!
  assert.equal(oldView.matchesCurrentSource, false)
  assert.equal(oldView.isActive, false)
  assert.equal(oldView.source.source?.assetId, scenario.asset.asset.id)
  assert.equal(oldView.source.source?.versionId, scenario.asset.version.versionId)
  assert.equal(overview.state.kind, 'reference')
  assert.equal(overview.state.activeProposalId, null)
}

async function assertStaleRejected(
  scenario: ReferenceScenario,
  oldAnalysis: AnalysisView,
  oldProposal: ProposalView,
): Promise<void> {
  const staleActivate = await referenceRequest(
    ctx,
    scenario,
    'POST',
    `/proposals/${oldProposal.proposalId}/activate`,
    {},
  )
  assertError(staleActivate, 409, 'CY_REFERENCE_PROPOSAL_SOURCE_MISMATCH')
  const staleGenerate = await referenceRequest(
    ctx,
    scenario,
    'POST',
    `/analyses/${oldAnalysis.analysisId}/proposals`,
    { profileKey: 'style-default' },
  )
  assertError(staleGenerate, 409, 'CY_REFERENCE_PROPOSAL_SOURCE_MISMATCH')
  const layoutAfterReference = await referenceRequest(ctx, scenario, 'POST', '/layout-proposals', {
    layoutKey: 'atlas-route',
  })
  assertError(layoutAfterReference, 409, 'CY_REFERENCE_LAYOUT_UNAVAILABLE')
}

async function createAndActivateNewProposal(
  scenario: ReferenceScenario,
  assetB: UploadedAsset,
  analysisB: AnalysisView,
  oldProposal: ProposalView,
): Promise<void> {
  const proposalB = await createReferenceProposal(ctx, scenario, analysisB.analysisId, {
    profileKey: 'style-default',
  })
  assert.equal(proposalB.source.kind, 'reference')
  assert.equal(proposalB.source.source?.assetId, assetB.asset.id)
  assert.equal(proposalB.source.source?.versionId, assetB.version.versionId)
  const activatedB = await activateProposal(ctx, scenario, proposalB.proposalId)
  assert.equal(activatedB.isActive, true)
  const final = await getOverview(ctx, scenario)
  assert.equal(final.state.activeProposalId, proposalB.proposalId)
  assert.equal(final.proposals.find((item) => item.proposalId === oldProposal.proposalId)?.isActive, false)
  assert.equal(final.proposals.find((item) => item.proposalId === proposalB.proposalId)?.isActive, true)
}

test('换片后旧提案不可激活也不可冒用新来源', async () => {
  const { scenario, analysis, proposal } = await prepareActivatedProposal('switch1', 4)
  const assetB = await uploadReferenceVideo(env, ctx, scenario, 'second-reference', 9)
  const analysisB = await createAnalysis(ctx, scenario, {
    asset: assetB,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  assert.notEqual(analysis.analysisId, analysisB.analysisId)
  await assertStaleOverview(scenario, analysis, proposal)
  await assertStaleRejected(scenario, analysis, proposal)
  await createAndActivateNewProposal(scenario, assetB, analysisB, proposal)
})

async function assertProbeFailure(scenario: ReferenceScenario): Promise<void> {
  const simulator = env.simulator!
  const framesBefore = frameSubmissions(env)
  simulator.failNextProbe(503, 'MEDIA_UNAVAILABLE', true)
  const response = await referenceRequest(ctx, scenario, 'POST', '/analyses', {
    assetId: scenario.asset.asset.id,
    versionId: scenario.asset.version.versionId,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  assertError(response, 503, 'CY_REFERENCE_PROBE_UNAVAILABLE')
  assert.equal(frameSubmissions(env), framesBefore)
}

async function assertFrameFailure(scenario: ReferenceScenario): Promise<void> {
  const simulator = env.simulator!
  const framesBefore = frameSubmissions(env)
  simulator.setFrameFixture(scenario.asset.version.versionId, {
    bytes: scenario.frame.bytes,
    width: 640,
    height: 360,
    fail: { code: 'MEDIA_FRAME_FAILED' },
  })
  const response = await referenceRequest(ctx, scenario, 'POST', '/analyses', {
    assetId: scenario.asset.asset.id,
    versionId: scenario.asset.version.versionId,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  assertError(response, 502, 'CY_REFERENCE_FRAME_FAILED')
  assert.equal(frameSubmissions(env) - framesBefore, 1)
}

test('探测失败和关键帧失败不落分析记录且保持无参考状态', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'fail1', 7)
  await assertProbeFailure(scenario)
  await assertFrameFailure(scenario)
  const overview = await getOverview(ctx, scenario)
  assert.equal(overview.state.kind, 'no-reference')
  assert.equal(overview.analyses.length, 0)
})
