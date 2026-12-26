import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  bodyOf,
  createReferenceScenario,
  referenceContext,
  referenceRequest,
  seedStyleProfile,
  frameSubmissions,
} from './support/reference-http-flow.mts'
import { assertError, createReferenceProposal, type AnalysisView } from './support/reference-http-asserts.mts'

test('CY-005 五帧提案重放隔离，记录统一网关的实际文本与媒体差异', { timeout: 80000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'cy005parity',
    label: '提案五帧',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
  })
  t.after(() => env.stop())
  const ctx = referenceContext(env)
  const scenario = await createReferenceScenario(env, ctx, 'guided')
  seedStyleProfile(env, scenario.group, 'style-default', 'vendor-l-style-proposal-v1')
  const assetId = scenario.asset.asset.id
  const versionId = scenario.asset.version.versionId
  const request = { assetId, versionId, startSeconds: 0, endSeconds: 2, requestKey: 'guided-one' }
  const send = (body: unknown) => referenceRequest(ctx, scenario, 'POST', '/analyses', body)
  const guided = { ...request, sampling: 'proposal' }
  const { analysis } = bodyOf<{ analysis: AnalysisView }>(await send(guided), 201)
  assert.equal(analysis.frameCount, 5)
  assert.equal(
    bodyOf<{ analysis: AnalysisView }>(await send(guided), 200).analysis.analysisId,
    analysis.analysisId,
  )
  assertError(await send(request), 409, 'CY_REFERENCE_REQUEST_CONFLICT')
  assert.equal(frameSubmissions(env), 5)
  const params = {
    profileKey: 'style-default',
    parameters: { tone: 'clean' },
    idempotencyKey: 'guided-style',
  }
  const result = await createReferenceProposal(ctx, scenario, analysis.analysisId, params)
  const replay = await createReferenceProposal(ctx, scenario, analysis.analysisId, params, 200)
  assert.equal(replay.proposalId, result.proposalId)
  const calls = env.modelsSimulator?.requests.filter(
    (r) => r.method === 'POST' && r.path === '/v1/models/invocations',
  )
  assert.equal(calls?.length, 1)
  checkGateway(t, calls[0]?.body, assetId, versionId, scenario.frame.sha256)
})

function checkGateway(t: TestContext, body: unknown, assetId: string, versionId: string, sha256: string) {
  const sent = body as {
    input: { messages: { role: string; content: string }[]; responseFormat: { name: string; type: string } }
    profileKey: string
    parameters: unknown
  }
  assert.equal(sent.profileKey, 'style-default')
  assert.deepEqual(sent.parameters, { tone: 'clean' })
  assert.equal(sent.input.responseFormat.type, 'json_schema')
  assert.equal(sent.input.responseFormat.name, 'cy_style_proposal')
  const messages = sent.input.messages
  assert.deepEqual(
    messages.map((m) => m.role),
    ['system', 'user'],
  )
  const text = messages[1]!.content
  t.diagnostic(
    'style.propose UTF-8 SHA256 ' +
      messages.map((m) => createHash('sha256').update(m.content).digest('hex')).join(' '),
  )
  const brief = JSON.parse(text.slice(text.indexOf('\n') + 1)) as {
    reference: { assetId: string; versionId: string }
    frames: { fraction: number; sha256: string }[]
  }
  assert.equal(brief.reference.assetId, assetId)
  assert.equal(brief.reference.versionId, versionId)
  assert.deepEqual(
    brief.frames.map((f) => f.fraction),
    [0.11, 0.33, 0.56, 0.78, 0.92],
  )
  assert.ok(brief.frames.every((f) => f.sha256 === sha256))
}
