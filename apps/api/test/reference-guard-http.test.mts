import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  addWorkspaceAccount,
  bodyOf,
  createReferenceScenario,
  frameSubmissions,
  referenceContext,
  referenceRequest,
  referenceRequestWithCookie,
  seedStyleProfile,
} from './support/reference-http-flow.mts'
import {
  assertError,
  createAnalysis,
  createReferenceProposal,
  type AnalysisView,
  type ProposalView,
} from './support/reference-http-asserts.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

type GuardScenario = Awaited<ReturnType<typeof createReferenceScenario>>

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'refguard',
    label: '参考片权限与幂等 API',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  ctx = referenceContext(env)
})

after(async () => {
  await env?.stop()
})

async function assertAnalysisIdempotency(scenario: GuardScenario, analysis: AnalysisView): Promise<void> {
  const framesAfter = frameSubmissions(env)
  const replay = bodyOf<{ analysis: AnalysisView; replayed: boolean }>(
    await referenceRequest(ctx, scenario, 'POST', '/analyses', {
      assetId: scenario.asset.asset.id,
      versionId: scenario.asset.version.versionId,
      startSeconds: 0.5,
      endSeconds: 2,
      requestKey: 'ana-idem',
    }),
    200,
  )
  assert.equal(replay.replayed, true)
  assert.equal(replay.analysis.analysisId, analysis.analysisId)
  assert.equal(frameSubmissions(env), framesAfter)
  const conflict = await referenceRequest(ctx, scenario, 'POST', '/analyses', {
    assetId: scenario.asset.asset.id,
    versionId: scenario.asset.version.versionId,
    startSeconds: 0.5,
    endSeconds: 1.5,
    requestKey: 'ana-idem',
  })
  assertError(conflict, 409, 'CY_REFERENCE_REQUEST_CONFLICT')
  assert.equal(frameSubmissions(env), framesAfter)
}

async function assertViewerReadOnly(scenario: GuardScenario, proposal: ProposalView): Promise<void> {
  const viewerCookie = await addWorkspaceAccount(
    ctx,
    scenario.group,
    `ref-viewer-${Date.now()}@example.test`,
    'viewer',
  )
  const read = await referenceRequestWithCookie(ctx, scenario, viewerCookie, { method: 'GET' })
  assert.equal(read.status, 200, read.text)
  const viewerAnalyze = await referenceRequestWithCookie(ctx, scenario, viewerCookie, {
    method: 'POST',
    suffix: '/analyses',
    body: {
      assetId: scenario.asset.asset.id,
      versionId: scenario.asset.version.versionId,
      startSeconds: 0.5,
      endSeconds: 2,
    },
  })
  assert.equal(viewerAnalyze.status, 403, viewerAnalyze.text)
  const viewerActivate = await referenceRequestWithCookie(ctx, scenario, viewerCookie, {
    method: 'POST',
    suffix: `/proposals/${proposal.proposalId}/activate`,
    body: {},
  })
  assert.equal(viewerActivate.status, 403, viewerActivate.text)
}

async function assertCrossWorkbench(): Promise<void> {
  const icGroup = await createSyntheticGroup(ctx, 'ref-cross', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, '跨工作台参考片')
  const cross = await referenceRequest(ctx, { group: icGroup, project: icProject }, 'GET')
  assertError(cross, 403, 'CY_REFERENCE_WORKBENCH_FORBIDDEN')
}

async function assertProjectIsolation(
  scenario: GuardScenario,
  analysis: AnalysisView,
  proposal: ProposalView,
): Promise<void> {
  const project2 = await createNamedProject(ctx, scenario.group, '隔离参考片项目')
  const other = { group: scenario.group, project: project2 }
  const otherOverview = bodyOf<{
    overview: { state: { kind: string }; analyses: unknown[]; proposals: unknown[] }
  }>(await referenceRequest(ctx, other, 'GET'), 200).overview
  assert.equal(otherOverview.state.kind, 'no-reference')
  assert.equal(otherOverview.analyses.length, 0)
  assert.equal(otherOverview.proposals.length, 0)
  const foreignAnalysis = await referenceRequest(ctx, other, 'GET', `/analyses/${analysis.analysisId}`)
  assertError(foreignAnalysis, 404, 'CY_REFERENCE_ANALYSIS_NOT_FOUND')
  const foreignProposal = await referenceRequest(ctx, other, 'GET', `/proposals/${proposal.proposalId}`)
  assertError(foreignProposal, 404, 'CY_REFERENCE_PROPOSAL_NOT_FOUND')
  const foreignActivate = await referenceRequest(
    ctx,
    other,
    'POST',
    `/proposals/${proposal.proposalId}/activate`,
    {},
  )
  assertError(foreignActivate, 404, 'CY_REFERENCE_PROPOSAL_NOT_FOUND')
}

test('分析重放保持幂等，只读成员、跨工作台和跨项目被隔离', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'idem1', 6)
  seedStyleProfile(env, scenario.group, 'style-default', 'vendor-l-style-proposal-v1')
  const analysis = await createAnalysis(ctx, scenario, {
    asset: scenario.asset,
    startSeconds: 0.5,
    endSeconds: 2,
    requestKey: 'ana-idem',
  })
  await assertAnalysisIdempotency(scenario, analysis)
  const proposal = await createReferenceProposal(ctx, scenario, analysis.analysisId, {
    profileKey: 'style-default',
  })
  await assertViewerReadOnly(scenario, proposal)
  await assertCrossWorkbench()
  await assertProjectIsolation(scenario, analysis, proposal)
})
