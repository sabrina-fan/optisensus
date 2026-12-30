import { startRemakePeer } from './support/ic-015-peer.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { referenceOf } from './support/remake-http-harness-assertions.mts'
import assert from 'node:assert/strict'
import { speechEndpoint } from './support/ic-speech-lookup.mts'
import { test, type TestContext } from 'node:test'
import { startRemakePlanHarness, syntheticMultiShotBytes } from './support/remake-plan-http-harness.mts'
import { analysisResponseWith, validAnalysis } from './support/mp-006-view-fixtures.mts'
import { startPlatformGateway } from './support/platform-gateway.mts'

async function loseAnalysis(t: TestContext, accepted = true) {
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const sc = await h.scenario('speech-lookup')
  const ns = sc.group.namespace
  h.seedSpeechProfiles(ns)
  const video = await h.uploadMedia(sc, {
    category: 'video',
    fileName: 'sample.mp4',
    contentType: 'video/mp4',
    bytes: syntheticMultiShotBytes(),
  })
  const ref = await h.refReq(sc, '', {
    method: 'POST',
    body: { assetId: video.asset.id, versionId: video.version.versionId },
  })
  const reference = referenceOf(ref, 201)
  const speechProfileKey = 'speech-analysis-default'
  const body = {
    requestKey: 'ic-lookup',
    name: '原单找回',
    referenceId: reference.id,
    speechProfileKey,
    speechOptions: { silence: { noiseDb: -45, minDurationMs: 620 } },
  }
  const submit = () => h.planReq(sc, '', { method: 'POST', body })
  const sim = h.modelSimulator
  if (accepted) sim.loseNextSpeechResponseAfterCommit()
  else sim.loseNextAnalysisBeforeCommit()
  const lost = await submit()
  assert.equal(lost.status, 503, lost.text)
  const sent = sim.requests.find((r) => r.path === '/v1/speech/analyses')!.body as {
    source: { readGrant: { sha256: string; objectVersion: string; byteSize: number } }
    context: { actorId: string; traceId: string }
  }
  const { sha256, objectVersion, byteSize } = sent.source.readGrant
  const source = { sha256, objectVersion, byteSize }
  return { h, ns, submit, sim, sent, source, speechProfileKey, sc, body }
}

async function restart(t: TestContext, fixture: Awaited<ReturnType<typeof loseAnalysis>>) {
  const { h, sim, source, speechProfileKey } = fixture
  const receipt = analysisResponseWith({
    ...validAnalysis(),
    purpose: 'speech.analysis',
    profileKey: speechProfileKey,
    parameters: {},
    source,
  })
  const reads: unknown[] = []
  const url = await speechEndpoint(t, (_req, res, raw) => {
    reads.push(JSON.parse(raw))
    if (reads.length === 1) {
      res.writeHead(503, { 'content-type': 'application/json' }).end('{}')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(receipt))
  })
  const gateway = await startPlatformGateway({
    routes: [
      { prefix: '/v1/speech/analyses/lookup', target: url },
      { prefix: '/v1/models/', target: sim.url },
      { prefix: '/v1/speech/', target: sim.url },
    ],
    fallback: h.platform.url,
  })
  t.after(() => gateway.close())
  await h.restart({ TC_PLATFORM_BASE_URL: gateway.url })
  return reads
}

test('IC-015 丢回执后重启换模，原单只读恢复，不再下载或签发授权', { timeout: 60000 }, async (t) => {
  const fixture = await loseAnalysis(t)
  const { h, ns, submit, sim, sent, source, speechProfileKey } = fixture
  const reads = await restart(t, fixture)
  sim.publish(ns, speechProfileKey, { modelId: 'speech-v2' })
  const grants = h.platform.readGrants.length
  sim.setAuthorization(ns, speechProfileKey, 'revoked', null)
  const denied = await submit()
  assert.equal(denied.status, 403, denied.text)
  assert.equal(reads.length, 0)
  assert.ok(!denied.text.includes('spa_test_001'))
  sim.setAuthorization(ns, speechProfileKey, 'active', null)
  assert.ok((await submit()).status >= 500)
  const recovered = await submit()
  assert.equal(h.platform.readGrants.length, grants)
  assert.equal(recovered.status, 201, recovered.text)
  assert.equal(
    (recovered.body as { plan: { activeAnalysisId: string } }).plan.activeAnalysisId,
    'spa_test_001',
  )
  assert.equal(reads.length, 2)
  for (const read of reads as (typeof sent)[]) {
    assert.deepEqual(read, {
      ...sent,
      context: { ...sent.context, traceId: read.context.traceId },
      source: { readGrant: source },
    })
  }
  assert.equal(sim.requests.filter((r) => r.path === '/v1/speech/analyses').length, 1)
})

async function usage(f: Awaited<ReturnType<typeof loseAnalysis>>) {
  const response = await f.h.context().client.request(usagePath(f.sc, '/summary'), {
    cookie: f.sc.group.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  const { reservations, ledgerEntries, totals } = response.body as SummaryView
  return { reservations, ledgerEntries, totals }
}

test('IC-015 明确查无后停用、重新授权和重启只查原键，迟到回执可恢复', { timeout: 45000 }, async (t) => {
  const fixture = await loseAnalysis(t, false)
  const { h, sim, submit, ns, speechProfileKey, sc, body } = fixture
  const before = await usage(fixture)
  const speechPosts = () => sim.requests.filter((r) => r.path === '/v1/speech/analyses')
  const grants = h.platform.readGrants.length
  sim.setProfileEnabled(ns, speechProfileKey, false)
  try {
    const denied = await submit()
    assert.equal(denied.status, 403, denied.text)
    assert.equal(speechPosts().length, 1)
    assert.equal(h.platform.readGrants.length, grants)
  } finally {
    sim.setProfileEnabled(ns, speechProfileKey, true)
  }
  sim.loseNextAnalysisBeforeCommit()
  assert.equal((await submit()).status, 503)
  assert.equal(speechPosts().length, 1)
  await h.restart()
  const pending = await submit()
  assert.equal(pending.status, 503, pending.text)
  assert.equal((pending.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
  assert.equal(speechPosts().length, 1)
  assert.equal(h.platform.readGrants.length, grants)
  const lookups = () => sim.requests.filter((r) => r.path === '/v1/speech/analyses/lookup')
  assert.equal(lookups().length, 3)
  const peer = await startRemakePeer(t, h)
  const path = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/ic/projects/${sc.project.id}/remake-plans`
  const retry = await peer.request(path, { method: 'POST', body, cookie: sc.group.account.cookie })
  assert.equal(retry.status, 503, retry.text)
  assert.equal((retry.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
  assert.deepEqual(await usage(fixture), before)
  assert.equal(h.platform.readGrants.length, grants)
  assert.equal(speechPosts().length, 1)
  const orders = sim.requests.filter((r) => r.path.startsWith('/v1/speech/analyses'))
  assert.equal(new Set(orders.map((r) => (r.body as { idempotencyKey: string }).idempotencyKey)).size, 1)
  assert.equal(orders.filter((r) => r.path.endsWith('/lookup')).length, 4)
  const reads = await restart(t, fixture)
  assert.equal((await submit()).status, 503)
  const restored = await submit()
  assert.equal(restored.status, 201, restored.text)
  assert.equal(
    (restored.body as { plan: { activeAnalysisId: string } }).plan.activeAnalysisId,
    'spa_test_001',
  )
  for (const read of reads as (typeof fixture.sent)[]) {
    assert.deepEqual(read, {
      ...fixture.sent,
      context: { ...fixture.sent.context, traceId: read.context.traceId },
      source: { readGrant: fixture.source },
    })
  }
  assert.equal(reads.length, 2)
  assert.equal(speechPosts().length, 1)
  assert.equal(h.platform.readGrants.length, grants)
})
