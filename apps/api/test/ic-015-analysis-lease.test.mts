import { openingIdFor } from './support/permissions-http-flow.mts'
import { checkAnalysisRecovery } from './support/ic-015-speech-assertions.mts'
import { startRemakePeer } from './support/ic-015-peer.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer, request } from 'node:http'
import { test, type TestContext } from 'node:test'
import { connectRemakePlanStore } from '../src/remake-plan-store.ts'
import type { ApiResponse } from './support/identity-http-client.mts'
import { signInAgain } from './support/personal-assets-http-setup.mts'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  type RemakePlanHarness,
} from './support/remake-plan-http-harness.mts'
import { modelRequests } from './support/script-video-http-model-helpers.mts'

async function fixture(t: TestContext, label: string) {
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const sc = await h.scenario(label, 'ic')
  const { workspaceId, namespace, account } = sc.group
  h.seedOcrProfiles(namespace)
  h.seedSpeechProfiles(namespace)
  const video = await h.uploadMedia(sc, {
    category: 'video',
    purpose: 'reference',
    contentType: 'video/mp4',
    fileName: 'lease.mp4',
    bytes: syntheticMultiShotBytes(),
  })
  const { versionId: sourceVersionId } = video.version
  const source = { assetId: video.asset.id, versionId: sourceVersionId }
  const ref = await h.refReq(sc, '', {
    method: 'POST',
    body: source,
  })
  assert.equal(ref.status, 201, ref.text)
  const referenceId = (ref.body as { reference: { id: string } }).reference.id
  const input = {
    name: label,
    referenceId,
    requestKey: 'lease-' + label,
    ocrProfileKey: 'ocr-default',
    cuts: [10, 40],
  }
  const path = `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${sc.project.id}/remake-plans`
  return { h, sc, account, namespace, workspaceId, sourceVersionId, input, path }
}

// 只暂停旧 API 的第一份已受理回执。新 API 仍可从同一模拟器按键查单。
async function holdReceipt(t: TestContext, h: RemakePlanHarness, drop?: unknown[]) {
  const events = new EventEmitter()
  const accepted = once(events, 'accepted').then(() => undefined)
  const resume = once(events, 'release')
  const server = createServer((req, res) => {
    if (drop) {
      const chunks: Buffer[] = []
      req.on('data', (chunk) => chunks.push(chunk))
      req.on('end', () => {
        drop.push(JSON.parse(Buffer.concat(chunks).toString()))
        res.destroy()
      })
      return
    }
    const upstream = request(
      h.modelSimulator.url + '/v1/models/invocations',
      { method: 'POST', headers: req.headers },
      (reply) => {
        if (reply.statusCode === 202) events.emit('accepted')
        void resume.then(() => {
          res.writeHead(reply.statusCode!, reply.headers)
          reply.pipe(res)
        })
      },
    )
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    events.emit('release')
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    url: 'http://127.0.0.1:' + address.port,
    accepted,
    release: () => events.emit('release'),
  }
}

async function oldApi(t: TestContext, h: RemakePlanHarness, drop?: unknown[]) {
  const gate = await holdReceipt(t, h, drop)
  return { gate, client: await startRemakePeer(t, h, gate.url) }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

async function expireLease(f: Fixture, key: string, started: number) {
  const url = f.h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname))
  const store = await connectRemakePlanStore(url)
  try {
    const scope = {
      workspaceId: f.workspaceId,
      ownerNamespace: f.namespace,
      projectId: f.sc.project.id,
      workbench: 'ic' as const,
    }
    const plan = await store.findPlanByRequestKey(scope, f.input.requestKey)
    assert.ok(plan?.acceptance)
    assert.equal(plan.referenceId, f.input.referenceId)
    assert.equal(plan.analysisStatus, 'pending')
    assert.equal(plan.acceptance.ocr.length, 1)
    assert.equal(plan.acceptance.ocr[0]?.key, key)
    const renewedAt = plan.acceptance.leaseUntil - 120_000
    assert.ok(renewedAt >= started && renewedAt <= Date.now())
    // 仅调整该合成计划的租约。checkpoint 同时校验项目、版本、代次及旧持有者令牌。
    await store.checkpoint(plan, { ...plan.acceptance, leaseUntil: Date.now() - 1 })
  } finally {
    await store.disconnect()
  }
}

async function paused(event: Promise<void>, response: Promise<ApiResponse>) {
  await Promise.race([event, response.then((r) => assert.fail('未到达暂停点 ' + r.status))])
}

function assertUsage({ h, namespace }: Fixture, start: number, count: number) {
  const sim = h.modelSimulator
  const ids = sim.operations
    .slice(start)
    .filter((op) => op.kind === 'submit')
    .map((op) => {
      const accepted = sim.invocation(namespace, op.invocationId)
      assert.ok(accepted?.usageId && accepted.usage)
      assert.equal(accepted.purpose, 'vision.ocr')
      assert.equal(accepted.usage.providerFeeMicros, 55)
      return accepted.usageId
    })
  assert.equal(ids.length, count)
  assert.equal(new Set(ids).size, count)
}

test('IC-015 租约内拒绝抢占，到期按原键接管，旧回执不能覆盖新租约', { timeout: 45000 }, async (t) => {
  const f = await fixture(t, 'takeover')
  const { h } = f
  const { gate, client } = await oldApi(t, h)
  const sim = h.modelSimulator
  const start = sim.operations.length
  const at = sim.requests.length
  const started = Date.now()
  const old = client.request(f.path, { method: 'POST', cookie: f.account.cookie, body: f.input })
  try {
    await paused(gate.accepted, old)
    const first = modelRequests(sim).at(-1)!.body as { idempotencyKey: string }
    const cookie = await signInAgain(h.context(), f.account.email)
    assert.notEqual(cookie, f.account.cookie)
    const submit = () => h.planReq(f.sc, '', { method: 'POST', cookie, body: f.input })
    const early = await submit()
    assert.equal(early.status, 409, early.text.slice(0, 100))
    assert.equal((early.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_CONFLICT')
    assertUsage(f, start, 1)
    await expireLease(f, first.idempotencyKey, started)
    const grants = h.platform.readGrants.length
    const read = h.platform.pauseNextRead()
    const next = submit()
    try {
      await paused(read.started, next)
      gate.release()
      assert.equal((await old).status, 409)
      assert.equal((await submit()).status, 409)
    } finally {
      read.release()
    }
    const done = await next
    assert.equal(done.status, 201, done.text.slice(0, 120))
    const lookup = sim.requests.slice(at).find((r) => r.path.endsWith('/invocations/lookup'))
    assert.equal(new URLSearchParams(lookup?.search).get('idempotencyKey'), first.idempotencyKey)
    const renewed = h.platform.readGrants.slice(grants).filter((g) => g.versionId === f.sourceVersionId)
    assert.ok(renewed.some((g) => g.actorId === f.account.userId && g.ownerNamespace === f.namespace))
    const reopened = await submit()
    assert.equal(reopened.status, 200)
    assert.deepEqual(
      (reopened.body as { version: unknown }).version,
      (done.body as { version: unknown }).version,
    )
    assertUsage(f, start, 3)
  } finally {
    gate.release()
    await old
  }
})

type Detail = {
  plan: { planId: string; activeAnalysisId: string | null; analysisStatus: string; latestVersion: number }
  version: unknown
}

for (const accepted of [false, true])
  test(
    accepted
      ? 'IC-015 重新分析语音已受理但丢回执，取消 pending 不丢原单、不重复计量'
      : 'IC-015 重新分析失联，取消 pending 保留原键，明确查无只读待核',
    { timeout: 45000 },
    async (t) => {
      const f = await fixture(t, 'cancel')
      const { h } = f
      const speechProfileKey = 'speech-analysis-default'
      const created = await h.planReq(f.sc, '', {
        method: 'POST',
        body: { ...f.input, ocrProfileKey: undefined, speechProfileKey },
      })
      assert.equal(created.status, 201, created.text.slice(0, 100))
      const original = created.body as Detail
      assert.ok(original.plan.activeAnalysisId)
      const path = '/' + original.plan.planId
      const analyze = () =>
        h.planReq(f.sc, path + '/analyze', {
          method: 'POST',
          body: { cuts: f.input.cuts, ocrProfileKey: f.input.ocrProfileKey, speechProfileKey },
        })
      const sim = h.modelSimulator
      const at = sim.requests.length
      const start = sim.operations.length
      if (accepted) sim.loseNextSpeechResponseAfterCommit()
      else sim.loseNextAnalysisBeforeCommit()
      assert.equal((await analyze()).status, 503)
      assertUsage(f, start, 3)
      const grants = h.platform.readGrants.length
      const pending = await h.planReq(f.sc, path)
      assert.equal((pending.body as Detail).plan.analysisStatus, 'pending')
      const cancel = await h.planReq(f.sc, path + '/analysis/cancel', { method: 'POST', body: {} })
      const opened = (await h.planReq(f.sc, path)).body as Detail
      assert.deepEqual(opened.version, original.version)
      const recovered = await analyze()
      assert.equal(recovered.status, accepted ? 200 : 503, recovered.text.slice(0, 100))
      assertUsage(f, start, 3)
      const requests = sim.requests.slice(at)
      const speech = requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/analyses')
      checkAnalysisRecovery(h, at, grants, true)
      assert.equal(speech.length, 1)
      assert.equal(new Set(speech.map((r) => (r.body as { idempotencyKey: string }).idempotencyKey)).size, 1)
      assert.ok(!requests.some((r) => r.path.endsWith('/cancel')))
      assert.equal(cancel.status, 409)
      assert.equal((cancel.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_CONFLICT')
      assert.equal(opened.plan.analysisStatus, 'pending')
      assert.equal(opened.plan.activeAnalysisId, original.plan.activeAnalysisId)
      if (accepted) assert.equal((recovered.body as Detail).plan.latestVersion, 2)
      else {
        assert.equal((recovered.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
        const after = (await h.planReq(f.sc, path)).body as Detail
        assert.equal(after.plan.analysisStatus, 'pending')
        assert.deepEqual(after.version, original.version)
        assert.equal(after.plan.activeAnalysisId, original.plan.activeAnalysisId)
      }
    },
  )

async function setBudget(f: Fixture, operation: 'vision.ocr' | 'speech.analysis') {
  const speech = operation === 'speech.analysis'
  const model = speech ? 'vendor-speech-speech-analysis-default' : 'vendor-l-ocr-v1'
  const unit = 'provider_fee_micros'
  const usage = (suffix: string, method = 'GET', body?: unknown) =>
    f.h.context().client.request(usagePath(f.sc, '/' + suffix), { cookie: f.account.cookie, method, body })
  const account = await usage('budgets', 'PUT', {
    entitlementId: openingIdFor(f.namespace),
    userId: f.account.userId,
    model,
    unit,
    limitAmount: speech ? 1000 : 100,
  })
  assert.equal(account.status, 200, account.text)
  const rule = await usage('pricing-rules', 'POST', {
    entitlementId: openingIdFor(f.namespace),
    taskKind: speech ? 'speech' : 'model_invocation',
    operation,
    model,
    terms: [{ unit, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
  })
  assert.equal(rule.status, 201, rule.text)
  return async () => {
    const view = await usage('summary')
    assert.equal(view.status, 200, view.text)
    return view.body as SummaryView
  }
}

test('IC-015 POST 未到中台，另一 API 查无受理后原样补交，复用预算', { timeout: 45000 }, async (t) => {
  const f = await fixture(t, 'lost-before')
  const budget = await setBudget(f, 'vision.ocr')
  const { h } = f
  const dropped: unknown[] = []
  const { client } = await oldApi(t, h, dropped)
  const body = { ...f.input, cuts: [] }
  const sim = h.modelSimulator
  const start = sim.operations.length
  const first = await client.request(f.path, { method: 'POST', cookie: f.account.cookie, body })
  assert.ok(first.status >= 500, first.text)
  assert.equal(dropped.length, 1)
  assertUsage(f, start, 0)
  const reserved = await budget()
  assert.equal(reserved.totals.reservedAmount, 100)
  const assetsAt = h.platform.requests.length
  const peer = await startRemakePeer(t, h)
  const retry = () => peer.request(f.path, { method: 'POST', cookie: f.account.cookie, body })
  const restored = await retry()
  assert.equal(restored.status, 201, restored.text.slice(0, 150))
  assert.deepEqual((await retry()).body, { ...(restored.body as object), reused: true })
  assertUsage(f, start, 1)
  const original = dropped[0] as { context: { traceId: string }; idempotencyKey: string }
  const sent = modelRequests(sim).at(-1)?.body as typeof original
  assert.deepEqual(sent, { ...original, context: { ...original.context, traceId: sent.context.traceId } })
  const lookup = sim.requests.find((r) => r.path.endsWith('/invocations/lookup'))
  assert.equal(new URLSearchParams(lookup?.search).get('idempotencyKey'), original.idempotencyKey)
  assert.equal(
    h.platform.requests.slice(assetsAt).filter((r) => r.pathname === '/v1/storage/write-grants').length,
    0,
  )
  const final = await budget()
  assert.deepEqual(
    final.reservations.map((r) => r.id),
    [reserved.reservations[0]!.id],
  )
  assert.equal(final.ledgerEntries.filter((e) => e.reservedDelta > 0).length, 1)
  assert.equal(final.totals.reservedAmount, 0, JSON.stringify(final.ledgerEntries.map((e) => e.reason)))
  assert.equal(final.totals.settledAmount, 55)
})

test('IC-015 已受理丢回执时只查单，原预留结算且不补交', { timeout: 45000 }, async (t) => {
  const f = await fixture(t, 'lost-after')
  const budget = await setBudget(f, 'vision.ocr')
  const { h } = f
  const peer = await startRemakePeer(t, h)
  const retry = () =>
    peer.request(f.path, { method: 'POST', cookie: f.account.cookie, body: { ...f.input, cuts: [] } })
  h.modelSimulator.loseNextResponseAfterCommit()
  assert.equal((await retry()).status, 503)
  assert.equal((await budget()).totals.reservedAmount, 100)
  const done = await retry()
  assert.equal(done.status, 201, done.text.slice(0, 150))
  assertUsage(f, 0, 1)
  const final = await budget()
  assert.equal(final.reservations.length, 1)
  assert.equal(final.totals.reservedAmount, 0, JSON.stringify(final.ledgerEntries.map((e) => e.reason)))
  assert.equal(final.totals.settledAmount, 55)
})

test(
  'IC-015 受理后查单暂时不明保留原预留，重启换模后只对原 usageId 结算一次',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t, 'speech-fee')
    const { h, sc } = f
    const sim = h.modelSimulator
    const budget = await setBudget(f, 'speech.analysis')
    const speechProfileKey = 'speech-analysis-default'
    const submit = () =>
      h.planReq(sc, '', { method: 'POST', body: { ...f.input, ocrProfileKey: undefined, speechProfileKey } })
    sim.loseNextSpeechResponseAfterCommit()
    const lost = await submit()
    assert.equal(lost.status, 503, lost.text)
    const reserved = await budget()
    assert.equal(reserved.totals.reservedAmount, 100)
    const grants = h.platform.readGrants.length
    await h.restart()
    sim.publish(f.namespace, speechProfileKey, { modelId: 'speech-new' })
    for (const [status, code, expected] of [
      [503, 'SPEECH_UNAVAILABLE', 503],
      [404, 'NOT_FOUND', 502],
      [409, 'SPEECH_IDEMPOTENCY_CONFLICT', 409],
      [404, 'SPEECH_NOT_FOUND', 404],
    ] as const) {
      sim.failNextSpeech(status, code)
      const failure = await submit()
      assert.equal(failure.status, expected, failure.text)
      const unknown = await budget()
      assert.equal(unknown.totals.reservedAmount, 100)
      assert.equal(unknown.totals.settledAmount, 0)
      assert.equal(unknown.reservations.length, 1)
    }
    const found = await submit()
    assert.equal(found.status, 201, found.text)
    const { plan } = found.body as Detail
    assert.equal(plan.activeAnalysisId, 'spa_sim_1')
    assert.equal(plan.analysisStatus, 'analyzing')
    assert.equal(h.platform.readGrants.length, grants)
    const reconcile = () =>
      h.planReq(sc, '/' + plan.planId + '/analysis/reconcile', { method: 'POST', body: {} })
    sim.failNextSpeech(404, 'SPEECH_NOT_FOUND')
    assert.equal((await reconcile()).status, 404)
    const held = await budget()
    assert.equal(held.totals.reservedAmount, 100)
    assert.equal(held.totals.settledAmount, 0)
    assert.equal(h.platform.readGrants.length, grants)
    assert.equal((await reconcile()).status, 200)
    assert.equal((await reconcile()).status, 200)
    assert.equal((await submit()).status, 200)
    const final = await budget()
    assert.deepEqual(
      final.reservations.map((r) => [r.id, r.usageId, r.status]),
      [[reserved.reservations[0]!.id, 'usage_spa_sim_1', 'settled']],
    )
    assert.equal(final.totals.reservedAmount, 0)
    assert.equal(final.totals.settledAmount, 500)
    assert.equal(final.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
    assert.equal(sim.requests.filter((r) => r.path === '/v1/speech/analyses').length, 1)
    assert.equal(sim.requests.filter((r) => r.path === '/v1/speech/analyses/lookup').length, 5)
  },
)
