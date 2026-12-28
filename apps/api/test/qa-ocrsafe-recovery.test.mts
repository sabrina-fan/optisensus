import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { SummaryView } from './support/budgeted-call-http-fixtures.mts'
import type { RemakeScenario } from './support/remake-http-harness-types.mts'
import { referenceOf } from './support/remake-http-harness-assertions.mts'
import { startRemakePeer } from './support/ic-015-peer.mts'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  type RemakePlanHarness,
} from './support/remake-plan-http-harness.mts'
import { modelRequests } from './support/script-video-http-model-helpers.mts'

async function importReference(h: RemakePlanHarness, sc: RemakeScenario) {
  const { asset, version } = await h.uploadMedia(sc, {
    category: 'video',
    purpose: 'reference',
    fileName: 'frame.mp4',
    contentType: 'video/mp4',
    bytes: syntheticMultiShotBytes(),
  })
  const ref = await h.refReq(sc, '', {
    method: 'POST',
    body: { assetId: asset.id, versionId: version.versionId },
  })
  const reference = referenceOf(ref, 201)
  assert.equal(reference.sourceVersionId, version.versionId)
  assert.equal(reference.sha256, version.sha256)
  return reference.id
}

async function lostOrder(t: TestContext) {
  const h = await startRemakePlanHarness()
  t.after(() => h.close())
  const sc = await h.scenario('ocr-safe', 'ic')
  const { account, namespace, workspaceId } = sc.group
  h.seedOcrProfiles(namespace)
  const body = {
    name: 'OCR 恢复',
    requestKey: 'ocr-safe-key',
    referenceId: await importReference(h, sc),
    ocrProfileKey: 'ocr-default',
    cuts: [],
  }
  const root = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic'
  const usage = (path: string, method = 'GET', data?: unknown) =>
    h.context().client.request(root + '/usage/' + path, { method, cookie: account.cookie, body: data })
  const model = 'vendor-l-ocr-v1'
  const unit = 'provider_fee_micros'
  const limit = await usage('budgets', 'PUT', {
    entitlementId: openingIdFor(namespace),
    userId: account.userId,
    model,
    unit,
    limitAmount: 100,
  })
  assert.equal(limit.status, 200, limit.text)
  const price = async (estimateAmount: number) => {
    const result = await usage('pricing-rules', 'POST', {
      entitlementId: openingIdFor(namespace),
      taskKind: 'model_invocation',
      operation: 'vision.ocr',
      model,
      terms: [{ unit, estimateAmount, multiplierNumerator: 1, multiplierDenominator: 1 }],
    })
    assert.equal(result.status, 201, result.text)
  }
  await price(100)
  const summary = async () => {
    const result = await usage('summary')
    assert.equal(result.status, 200, result.text)
    return result.body as SummaryView
  }
  const submit = (client = h.context().client) =>
    client.request(root + '/projects/' + sc.project.id + '/remake-plans', {
      method: 'POST',
      cookie: account.cookie,
      body,
    })
  const sim = h.modelSimulator
  sim.failNextSubmit(503, 'PLATFORM_UNAVAILABLE')
  assert.equal((await submit()).status, 503)
  assert.equal((await summary()).totals.reservedAmount, 100)
  return { h, sim, namespace, submit, summary, price }
}

test(
  'IC-015 查无后撤权不发，重新授权并重启，两 API 并发只补交一次并结算原预留',
  { timeout: 60000 },
  async (t) => {
    const { h, sim, namespace, submit, summary } = await lostOrder(t)
    sim.setAuthorization(namespace, 'ocr-default', 'revoked', null)
    const denied = await submit()
    assert.equal(denied.status, 403, denied.text)
    assert.equal(modelRequests(sim).length, 1)
    const held = await summary()
    assert.equal(held.totals.reservedAmount, 100)
    sim.setAuthorization(namespace, 'ocr-default', 'active', null)
    await h.restart()
    const peer = await startRemakePeer(t, h)
    const gate = h.platform.pauseNextRead()
    const winner = submit(peer)
    try {
      await Promise.race([gate.started, winner.then((r) => assert.fail(r.text))])
      assert.equal((await submit()).status, 409)
    } finally {
      gate.release()
    }
    const result = await winner
    assert.equal(result.status, 201, result.text.slice(0, 150))
    assert.equal((await submit()).status, 200)
    const sent = modelRequests(sim)
    assert.equal(sent.length, 2)
    const original = sent[0]!.body as { context: { traceId: string } }
    const replay = sent[1]!.body as typeof original
    assert.deepEqual(replay, {
      ...original,
      context: { ...original.context, traceId: replay.context.traceId },
    })
    const final = await summary()
    assert.deepEqual(
      final.reservations.map((r) => r.id),
      [held.reservations[0]!.id],
    )
    assert.equal(final.totals.reservedAmount, 0)
    assert.equal(final.totals.settledAmount, 55)
    assert.equal(final.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  },
)

test('IC-015 查单超时、模型或价格变化时不补交，保留待核预算', { timeout: 60000 }, async (t) => {
  const { sim, namespace, submit, summary, price } = await lostOrder(t)
  sim.failNext(504, 'MODEL_INVOCATION_NOT_FOUND')
  assert.equal((await submit()).status, 503)
  sim.publish(namespace, 'ocr-default', { modelId: 'vendor-ocr-other' })
  const changed = await submit()
  assert.equal(changed.status, 409, changed.text)
  assert.equal(modelRequests(sim).length, 1)
  sim.publish(namespace, 'ocr-default', { modelId: 'vendor-l-ocr-v1' })
  await price(80)
  const repriced = await submit()
  assert.equal(repriced.status, 409, repriced.text.slice(0, 120))
  assert.equal((repriced.body as { code: string }).code, 'PRICING_RULE_CHANGED')
  assert.equal(modelRequests(sim).length, 1)
  const held = await summary()
  assert.equal(held.totals.reservedAmount, 100)
  assert.equal(held.totals.settledAmount, 0)
  assert.ok(held.ledgerEntries.some((e) => e.kind === 'review'))
})

test('IC-015 原键补交仍无回执，重启后只能查单，不再发送或释放预留', { timeout: 60000 }, async (t) => {
  const { h, sim, submit, summary } = await lostOrder(t)
  sim.failNextSubmit(503, 'PLATFORM_UNAVAILABLE')
  assert.equal((await submit()).status, 503)
  const requests = modelRequests(sim)
  assert.equal(requests.length, 2)
  const keys = requests.map((request) => (request.body as { idempotencyKey: string }).idempotencyKey)
  assert.equal(keys[0], keys[1])
  await h.restart()
  const start = sim.requests.length
  const waiting = await submit()
  assert.equal((waiting.body as { code: string }).code, 'REMAKE_PLAN_ANALYSIS_PENDING')
  const reads = sim.requests.slice(start)
  assert.ok(reads.every((r) => r.method === 'GET'))
  const lookup = reads.find((r) => r.path.endsWith('/invocations/lookup'))
  assert.equal(new URLSearchParams(lookup?.search).get('idempotencyKey'), keys[0])
  const held = await summary()
  assert.equal(held.reservations.length, 1)
  assert.equal(held.totals.reservedAmount, 100)
  assert.equal(held.totals.settledAmount, 0)
})
