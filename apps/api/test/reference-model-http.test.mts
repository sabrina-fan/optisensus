import { invocationView } from './support/mp-005-simulator-model.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { ReferenceScenario } from './support/reference-http-flow.mts'
import {
  bodyOf,
  createReferenceScenario,
  referenceContext,
  referenceRequest,
  seedStyleProfile,
} from './support/reference-http-flow.mts'
import {
  activateProposal,
  assertError,
  createAnalysis,
  createReferenceProposal,
  getOverview,
  patchProposal,
  type AnalysisView,
  type ProposalView,
} from './support/reference-http-asserts.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'refmodel',
    label: '参考片模型提案 API',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  ctx = referenceContext(env)
})

after(async () => {
  await env?.stop()
})

type ModelFixture = Awaited<ReturnType<typeof createReferenceScenario>>

function invocationPosts(): number {
  return env.modelsSimulator!.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v1/models/invocations',
  ).length
}

function assertProposalBase(proposal: ProposalView, analysis: AnalysisView, scenario: ModelFixture): void {
  assert.equal(proposal.kind, 'reference')
  assert.equal(proposal.analysisId, analysis.analysisId)
  assert.equal(proposal.profileKey, 'style-default')
  assert.equal(proposal.source.kind, 'reference')
  assert.equal(proposal.source.frames?.length, 4)
  assert.equal(proposal.source.frames?.[0]?.actualSeconds, analysis.frames[0]?.actualSeconds)
  assert.equal(proposal.content.title, '参考片节奏提案')
  assert.equal(proposal.content.layoutKey, 'stage-dark')
  assert.deepEqual(
    proposal.content.citations.map((item) => item.frameIndex),
    [0, 2],
  )
  assert.deepEqual(proposal.originalContent, proposal.content)
  assert.equal(proposal.history.length, 1)
  assert.equal(proposal.history[0]?.revision, 1)
  assert.equal(proposal.matchesCurrentSource, true)
  assert.equal(proposal.isActive, false)
  assert.equal(proposal.invocation.status, 'succeeded')
  assert.equal(proposal.invocation.purpose, 'style.propose')
  assert.equal(proposal.invocation.profileKey, 'style-default')
  assert.equal(proposal.invocation.modelId, 'vendor-l-style-proposal-v1')
  assert.equal(proposal.invocation.provider, 'http')
  assert.equal(proposal.invocation.configVersion, 1)
  assert.equal(proposal.invocation.replayed, false)
  assert.deepEqual(proposal.invocation.parameters, { tone: 'clean' })
  assert.match(String(proposal.invocation.inputDigest), /^[a-f0-9]{64}$/u)
  assert.equal('credentialAlias' in proposal.invocation, false)
  assert.equal(proposal.source.source?.assetId, scenario.asset.asset.id)
}

function assertSentModelRequest(analysis: AnalysisView, scenario: ModelFixture): void {
  const sent = env
    .modelsSimulator!.requests.filter(
      (entry) => entry.method === 'POST' && entry.path === '/v1/models/invocations',
    )
    .at(-1)?.body as Record<string, unknown>
  assert.equal(sent.purpose, 'style.propose')
  assert.equal(sent.profileKey, 'style-default')
  const sentInput = sent.input as {
    messages: { role: string; content: string }[]
    responseFormat: { type: string; name: string; schema: Record<string, unknown> }
  }
  assert.equal(sentInput.messages.length, 2)
  assert.equal(sentInput.responseFormat.type, 'json_schema')
  assert.equal(sentInput.responseFormat.name, 'cy_style_proposal')
  const schema = sentInput.responseFormat.schema
  assert.equal(schema.additionalProperties, false)
  assert.equal((schema.properties as Record<string, { type: string }>).frame?.type, 'integer')
  assert.ok(!(schema.required as string[]).includes('frame'))
  assert.ok(sentInput.messages[1]!.content.includes(analysis.frames[0]!.pointSeconds))
  assert.ok(sentInput.messages[1]!.content.includes(scenario.frame.sha256))
  assert.match(String(sent.idempotencyKey), /^cyref-[\da-f]{56}$/u)
}

async function assertReplayAndModelFailures(
  scenario: ReferenceScenario,
  analysis: AnalysisView,
  proposal: ProposalView,
): Promise<void> {
  const beforeReplay = invocationPosts()
  const replay = bodyOf<{ proposal: ProposalView; replayed: boolean }>(
    await referenceRequest(ctx, scenario, 'POST', `/analyses/${analysis.analysisId}/proposals`, {
      profileKey: 'style-default',
      parameters: { tone: 'clean' },
      idempotencyKey: 'prop-1',
    }),
    200,
  )
  assert.equal(replay.replayed, true)
  assert.equal(replay.proposal.proposalId, proposal.proposalId)
  const conflict = await referenceRequest(
    ctx,
    scenario,
    'POST',
    `/analyses/${analysis.analysisId}/proposals`,
    { profileKey: 'style-default', parameters: { tone: 'warm' }, idempotencyKey: 'prop-1' },
  )
  assertError(conflict, 409, 'CY_REFERENCE_REQUEST_CONFLICT')
  assert.equal(invocationPosts(), beforeReplay)
  for (const profileKey of ['style-invalid', 'style-badjson']) {
    const invalid = await referenceRequest(
      ctx,
      scenario,
      'POST',
      `/analyses/${analysis.analysisId}/proposals`,
      { profileKey },
    )
    assertError(invalid, 422, 'CY_REFERENCE_MODEL_OUTPUT_INVALID')
  }
  const missing = await referenceRequest(
    ctx,
    scenario,
    'POST',
    `/analyses/${analysis.analysisId}/proposals`,
    { profileKey: 'missing-profile' },
  )
  assertError(missing, 404, 'MODEL_PROFILE_NOT_FOUND')
  assert.equal((await getOverview(ctx, scenario)).proposals.length, 1)
}

async function editAndActivate(scenario: ReferenceScenario, proposal: ProposalView): Promise<void> {
  const edited = await patchProposal(ctx, scenario, proposal.proposalId, {
    expectedRevision: 1,
    changes: { summary: '人工润色后的摘要', citations: [{ frameIndex: 1, note: '第二帧补充说明' }] },
  })
  assert.equal(edited.revision, 2)
  assert.equal(edited.content.summary, '人工润色后的摘要')
  assert.equal(edited.content.citations[0]?.frameIndex, 1)
  assert.equal(edited.originalContent.summary, proposal.originalContent.summary)
  assert.equal(edited.history.length, 2)
  assert.equal(edited.history[1]?.revision, 2)
  assert.deepEqual(edited.invocation, proposal.invocation)
  const invalidCitation = await referenceRequest(
    ctx,
    scenario,
    'PATCH',
    `/proposals/${proposal.proposalId}`,
    { expectedRevision: 2, changes: { citations: [{ frameIndex: 9, note: '越界引用' }] } },
  )
  assertError(invalidCitation, 422, 'CY_REFERENCE_PROPOSAL_INVALID')
  const activated = await activateProposal(ctx, scenario, proposal.proposalId)
  assert.equal(activated.isActive, true)
  assert.equal(activated.matchesCurrentSource, true)
}

test('经统一模型网关生成结构化风格提案并支持追溯、编辑与重放', async () => {
  const scenario = await createReferenceScenario(env, ctx, 'model1', 5)
  seedStyleProfile(env, scenario.group, 'style-default', 'vendor-l-style-proposal-v1')
  seedStyleProfile(env, scenario.group, 'style-invalid', 'vendor-l-structured-invalid-v1')
  seedStyleProfile(env, scenario.group, 'style-badjson', 'vendor-l-structured-badjson-v1')
  const analysis = await createAnalysis(ctx, scenario, {
    asset: scenario.asset,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  const postsBefore = invocationPosts()
  const proposal = await createReferenceProposal(ctx, scenario, analysis.analysisId, {
    profileKey: 'style-default',
    parameters: { tone: 'clean' },
    idempotencyKey: 'prop-1',
  })
  assertProposalBase(proposal, analysis, scenario)
  assertSentModelRequest(analysis, scenario)
  assert.equal(invocationPosts() - postsBefore, 1)
  await assertReplayAndModelFailures(scenario, analysis, proposal)
  // Initial proposal + two invalid structured outputs + one missing-profile lookup attempt.
  assert.equal(invocationPosts() - postsBefore, 4)
  await editAndActivate(scenario, proposal)
  const sim = env.modelsSimulator!
  const original = sim.invocation(scenario.group.namespace, sim.operations[0]!.invocationId)
  assert.ok(original)
  const before = await getOverview(ctx, scenario)
  for (const status of ['cancelled', 'succeeded']) {
    const key = 'late-' + status
    sim.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: key,
      replayed: false,
      invocation: { ...invocationView(original), invocationId: key, status, cancelRequested: true },
    })
    const result = await referenceRequest(
      ctx,
      scenario,
      'POST',
      `/analyses/${analysis.analysisId}/proposals`,
      {
        profileKey: 'style-default',
        parameters: { tone: 'clean' },
        idempotencyKey: key,
      },
    )
    assertError(result, 502, 'CY_REFERENCE_MODEL_FAILED')
    assert.deepEqual((await getOverview(ctx, scenario)).proposals, before.proposals)
  }
})
