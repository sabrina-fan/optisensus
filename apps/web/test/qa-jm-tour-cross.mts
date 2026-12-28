import assert from 'node:assert/strict'
import test from 'node:test'
import { services, create, type Mixed, type Task } from '../../api/test/qa-jm-mixed-runtime.mts'
import { settle } from '../../api/test/qa-jm-mixed-billing.mts'
import { videoTariff } from '../../api/test/qa-jm-cny-runtime.mts'
import { profileKey, cny } from '../../api/test/qa-model-cost-runtime.mts'
import { assertJmError, listModels, modelsOf } from '../../api/test/support/jm-http-flow.mts'
import { attemptOfAttempt } from '../../api/test/support/jm-010-generation-fixtures.mts'
import { previewOf } from '../../api/test/support/jm-011-recovery-fixtures.mts'
import type { SegmentState } from '../../api/test/support/jm-013-segment-review-fixtures.mts'

async function deny(base: Mixed, task: Task, segmentIndex: number) {
  const before = await task.budget()
  const count = base.local.orders.length
  const key = 'profiles/' + profileKey + '/authorization'
  await base.post(key, { state: 'revoked' })
  const catalog = modelsOf(await listModels(base.ctx, base.group))
  assert.partialDeepStrictEqual(
    catalog.models.find((m) => m.profileKey === profileKey),
    { available: false, unavailableReason: 'MODEL_AUTHORIZATION_REVOKED' },
  )
  const request = {
    expectedVersion: await task.version(),
    segmentIndex,
    idempotencyKey: 'tour-denied-' + segmentIndex,
  }
  const denied = await task.generate('submit', request)
  console.log('denied', segmentIndex, denied.status, denied.text.slice(0, 120))
  assertJmError(denied, base.group, 403, 'JM_AUTHORIZATION_REVOKED')
  await base.post(key, { state: 'active' })
  const after = await task.budget()
  assert.deepEqual(after.requests, before.requests)
  assert.deepEqual(after.ledger_entries, before.ledger_entries)
  assert.deepEqual(after.account, before.account)
  assert.equal(base.local.orders.length, count)
}

async function submit(task: Task, segmentIndex: number) {
  const r = await task.generate('submit', {
    expectedVersion: await task.version(),
    segmentIndex,
    idempotencyKey: 'tour-run-' + segmentIndex,
  })
  const a = attemptOfAttempt(r)
  console.log(
    'submitted',
    segmentIndex,
    a.status,
    a.providerRequestId,
    a.artifact?.digest,
    a.references.map((r) => r.label),
  )
  assert.equal(a.status, 'succeeded', a.errorCode ?? '')
  assert.equal(a.resolution, '480p')
  return a
}

test('JM-010 带看双仓混价与撤权', async (t) => {
  const base = await services(t, false, true)
  const task = await create(base, '带看核价')
  await deny(base, task, 1)
  const first = await submit(task, 1)
  await settle(base, task, first, false, null)
  await task.confirm(first.versionId)
  await base.post('cost/prices', {
    ...videoTariff(),
    priceVersion: 'tour-admin',
    priceSource: 'admin',
    resolution: '480p',
  })
  assert.partialDeepStrictEqual((await task.budget()).rows[1], {
    price_source: 'admin',
    price_version: 'tour-admin',
    estimated_amount: 6000150,
    can_reserve: true,
  })
  await deny(base, task, 2)
  const second = await submit(task, 2)
  await settle(base, task, second, false, '6.000150')
  assert.ok(second.references.some((r) => r.label === 'first_segment_wardrobe'))
  const { next, history } = await reprice(base, task)
  await base.restart()
  await settle(base, task, next, true, '6.461700')
  const now = await segments(task)
  assert.deepEqual(now[0], history[0])
  assert.equal(now[0]?.versions[0]?.sha256, first.artifact?.digest)
  assert.equal(now[1]?.versions.length, 2)
  assert.equal(now[1]?.activeVersionId, next.versionId)
  assert.ok(second.artifact && next.artifact)
  assert.notEqual(next.artifact.digest, second.artifact.digest)
  assert.partialDeepStrictEqual(
    now[1]?.versions.find((v) => v.versionId === second.versionId),
    { isActive: false, sha256: second.artifact.digest, versionNumber: 1 },
  )
  assert.equal(now[1]?.versions.find((v) => v.isActive)?.sha256, next.artifact.digest)
  console.log('preserved', second.artifact.digest, 'active', next.artifact.digest)
  await checkLedger(base, task)
})

async function segments(task: Task) {
  const response = await task.get('/segment-reviews')
  assert.equal(response.status, 200)
  return (response.body as SegmentState).segments
}

async function reprice(base: Mixed, task: Task) {
  const history = await segments(task)
  const preview = async () => previewOf(await task.get('/generation/remake-preview?segmentIndex=2'))
  const old = await preview()
  assert.ok(old.eligible, JSON.stringify(old.blockers))
  await base.post('cost/prices', {
    ...videoTariff(),
    priceVersion: 'tour-channel',
    priceSource: 'provider',
    resolution: '480p',
    unitPriceCny: cny('70'),
  })
  const remake = (p: typeof old) =>
    task.generate('remake', {
      segmentIndex: 2,
      expectedVersion: p.taskVersion,
      previewSignature: p.previewSignature,
      idempotencyKey: 'tour-remake-' + p.previewSignature.slice(0, 10),
    })
  const before = await task.budget()
  const stale = await remake(old)
  console.log('stale', stale.status, stale.text.slice(0, 110))
  assertJmError(stale, base.group, 409, 'JM_REMAKE_PREVIEW_STALE')
  const after = await task.budget()
  assert.deepEqual(after.requests, before.requests)
  assert.deepEqual(after.ledger_entries, before.ledger_entries)
  assert.equal(base.local.orders.length, 2)
  const fresh = await preview()
  assert.equal(old.cost.additionalEstimatedAmount, 6000150)
  assert.equal(fresh.cost.additionalEstimatedAmount, 6461700)
  assert.notEqual(fresh.previewSignature, old.previewSignature)
  const next = attemptOfAttempt(await remake(fresh))
  assert.equal(next.status, 'succeeded')
  return { next, history }
}

async function checkLedger(base: Mixed, task: Task) {
  const result = await task.budget()
  assert.equal(result.requests.length, 3)
  assert.deepEqual(
    base.local.orders.map((o) => [o.id, o.resolution, o.duration]),
    [
      ['mixed-1', '480p', 5],
      ['mixed-2', '480p', 6],
      ['mixed-3', '480p', 6],
    ],
  )
  const row = (id: string) => result.requests.find((r) => r.provider_request_id === id)
  assert.partialDeepStrictEqual(row('mixed-1'), { reservation_id: null, price_source: 'unknown' })
  assert.partialDeepStrictEqual(row('mixed-2'), { price_version: 'tour-admin', price_source: 'admin' })
  assert.partialDeepStrictEqual(row('mixed-3'), {
    price_version: 'tour-channel',
    price_source: 'provider',
    reversed_amount: 2000000,
  })
  const reserves = result.ledger_entries.filter((e) => e.kind === 'reserve').map((e) => e.reserved_delta)
  assert.deepEqual(
    reserves.sort((a, b) => a - b),
    [6000150, 6461700],
  )
  assert.equal(result.actual_spent_total, 7750000)
  console.log('tour', base.local.orders, reserves, result.actual_spent_total)
}
