import { speechAnalysisEvidence } from './support/mp-006-analysis-fixtures.mts'
import { startRemakePeer } from './support/ic-015-peer.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { referenceOf } from './support/remake-http-harness-assertions.mts'
import assert from 'node:assert/strict'
import { speechEndpoint } from './support/ic-speech-lookup.mts'
import { test, type TestContext } from 'node:test'
import { startRemakePlanHarness, syntheticMultiShotBytes } from './support/remake-plan-http-harness.mts'
import { analysisResponseWith, validAnalysis } from './support/mp-006-view-fixtures.mts'
import { startPlatformGateway } from './support/platform-gateway.mts'

async function analysisFixture(t: TestContext, speechProfileKey: string) {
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
  const body = {
    requestKey: 'ic-lookup',
    name: '原单找回',
    referenceId: reference.id,
    speechProfileKey,
    speechOptions: { silence: { noiseDb: -45, minDurationMs: 620 } },
  }
  const submit = () => h.planReq(sc, '', { method: 'POST', body })
  const sim = h.modelSimulator
  return { h, ns, submit, sim, speechProfileKey, sc, body }
}

async function loseAnalysis(t: TestContext, accepted = true) {
  const fixture = await analysisFixture(t, 'speech-analysis-default')
  const { sim, submit } = fixture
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
  return { ...fixture, sent, source }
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

async function usage(f: Awaited<ReturnType<typeof analysisFixture>>) {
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

const vadProfile = {
  purpose: 'speech.vad',
  provider: 'volcengine-mediakit',
  modelId: 'detect-voice-activity',
  capabilities: ['speech.vad'],
  credentialAlias: 'speech-cred',
}

test(
  'IC-015 独立 VAD 必须显式选择，严格核对用途、能力、供应商、模型及授权',
  { timeout: 45000 },
  async (t) => {
    const { h, ns, sim, sc, body, submit, speechProfileKey } = await analysisFixture(t, 'alternate-vad')
    const profile = { ...vadProfile, profileKey: speechProfileKey }
    sim.seedProfile(ns, profile)
    const skipped = await h.planReq(sc, '', {
      method: 'POST',
      body: {
        name: '无语音选择',
        referenceId: body.referenceId,
        requestKey: 'no-selection',
      },
    })
    assert.equal(skipped.status, 201, skipped.text)
    assert.ok(!sim.requests.some((r) => r.path === '/v1/models/capabilities'))
    for (const patch of [
      { purpose: 'speech.transcribe' },
      { purpose: 'speech.analyze' },
      { capabilities: ['speech.analysis'] },
      { provider: 'http' },
      { modelId: 'separate-voice' },
    ]) {
      sim.seedProfile(ns, { ...profile, ...patch })
      const denied = await submit()
      assert.equal(denied.status, 403, JSON.stringify(patch))
      assert.equal((denied.body as { code: string }).code, 'SPEECH_ACCESS_DENIED')
    }
    sim.seedProfile(ns, profile)
    sim.setAuthorization(ns, speechProfileKey, 'active', '2020-01-01T00:00:00Z')
    assert.equal((await submit()).status, 403)
    sim.setAuthorization(ns, speechProfileKey, 'active', null)
    sim.setProfileEnabled(ns, speechProfileKey, false)
    assert.equal((await submit()).status, 403)
    assert.ok(!sim.requests.some((r) => r.path.startsWith('/v1/speech/')))
  },
)

const emptyRate = {
  value: null,
  spokenCharacters: 0,
  effectiveMs: null,
  excludedPauseMs: 0,
  wordCount: 0,
  timedWordCount: 0,
}

function checkVadPlan(body: unknown) {
  const { plan } = body as {
    plan: {
      planId: string
      analysis: {
        sound: {
          speech: { voice: unknown; speechRate: unknown; voiceComparison: unknown }
          voiceAudit: { speechRate: unknown }
        }
      }
    }
  }
  const { sound } = plan.analysis
  assert.deepEqual(sound.speech.voice, {
    source: 'model',
    intervals: [
      { beginMs: 0, endMs: 1560 },
      { beginMs: 3940, endMs: 5500 },
    ],
    totalMs: 3120,
  })
  assert.deepEqual(sound.speech.speechRate, emptyRate)
  assert.equal(sound.voiceAudit.speechRate, null)
  assert.deepEqual(sound.speech.voiceComparison, {
    overlapMs: 3120,
    cloudVoiceMs: 3120,
    localVoiceMs: 3120,
    consistent: true,
  })
  return plan
}

test('IC-015 独立 VAD 丢回执重启，查无只读原键，恢复区间且无词无语速', { timeout: 45000 }, async (t) => {
  const fixture = await analysisFixture(t, 'explicit-detector')
  const { h, ns, sim, sc, submit, speechProfileKey } = fixture
  const profile = { ...vadProfile, profileKey: speechProfileKey }
  sim.seedProfile(ns, profile)
  sim.setAnalysisScenario({
    submitStatus: 'succeeded',
    evidence: { ...speechAnalysisEvidence(), speechRate: emptyRate },
  })
  sim.loseNextSpeechResponseAfterCommit()
  const lost = await submit()
  assert.equal(lost.status, 503, lost.text)
  const speech = () => sim.requests.filter((r) => r.path.startsWith('/v1/speech/'))
  const sent = speech()[0]!
  assert.equal(sent.path, '/v1/speech/analyses')
  assert.equal(sent.claims?.actorId, sc.group.account.userId)
  assert.equal(sent.claims?.ownerNamespace, ns)
  const original = sent.body as { model: unknown; idempotencyKey: string }
  assert.ok(original.idempotencyKey)
  assert.deepEqual(original.model, { purpose: 'speech.vad', profileKey: 'explicit-detector', parameters: {} })
  const grants = h.platform.readGrants.length
  const held = await usage(fixture)
  await h.restart()
  const changed = await h.planReq(sc, '', {
    method: 'POST',
    body: { ...fixture.body, speechProfileKey: 'speech-analysis-default' },
  })
  assert.equal(changed.status, 409, changed.text)
  sim.setAuthorization(ns, speechProfileKey, 'revoked', null)
  assert.equal((await submit()).status, 403)
  sim.seedProfile(ns, { ...profile, purpose: 'speech.analysis', capabilities: ['speech.analysis'] })
  assert.equal((await submit()).status, 403)
  assert.equal(speech().length, 1)
  sim.seedProfile(ns, profile)
  sim.failNextSpeech(404, 'SPEECH_NOT_FOUND')
  const pending = await submit()
  assert.equal(pending.status, 503, pending.text)
  assert.equal((pending.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
  assert.deepEqual(await usage(fixture), held)
  const restored = await submit()
  assert.equal(restored.status, 201, restored.text)
  const plan = checkVadPlan(restored.body)
  const opened = await h.planReq(sc, '/' + plan.planId)
  assert.deepEqual((opened.body as { plan: unknown }).plan, plan)
  assert.equal((await submit()).status, 200)
  assert.equal(h.platform.readGrants.length, grants)
  assert.equal(speech().length, 3)
  for (const read of speech().slice(1)) {
    assert.equal(read.path, '/v1/speech/analyses/lookup')
    assert.equal(read.claims?.actorId, sc.group.account.userId)
    assert.equal(read.claims?.ownerNamespace, ns)
    assert.equal((read.body as typeof original).idempotencyKey, original.idempotencyKey)
    assert.deepEqual((read.body as typeof original).model, original.model)
  }
})
