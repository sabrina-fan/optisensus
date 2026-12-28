import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { proposeMedia } from './support/ic-hypit-media-live-proposal.mts'
import type { Live } from './support/ic-hypit-media-live.mts'
import { gridLive, finishFrame, verifyPixels } from './support/ic-hypit-grid-live.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
const turnKey = 'grid-turn'
const profileKey = 'grid-chat'
const spec = {
  action: 'tiles',
  startSec: 0,
  endSec: 0.25,
  everySec: 0.05,
  frames: 4,
  columns: 2,
  rows: 1,
  cell: 160,
  labelTime: true,
} as const
async function budget(f: Live) {
  const { group } = f
  const usage = (suffix: string, method = 'GET', body?: unknown) =>
    f.h.context().client.request(usagePath({ group }, suffix), { cookie: group.account.cookie, method, body })
  const model = 'synthetic-grid'
  const unit = 'compute_ms'
  const put = await usage('/budgets', 'PUT', {
    entitlementId: openingIdFor(group.namespace),
    model,
    unit,
    limitAmount: 80,
    userId: group.account.userId,
  })
  assert.equal(put.status, 200, put.text)
  const rule = await usage('/pricing-rules', 'POST', {
    entitlementId: openingIdFor(group.namespace),
    taskKind: 'hypit_media',
    operation: 'media.frame',
    model,
    terms: [{ unit, estimateAmount: 10, multiplierNumerator: 1, multiplierDenominator: 1 }],
  })
  assert.equal(rule.status, 201, rule.text)
  return async (reservedAmount: number, settledAmount: number) => {
    const response = await usage('/summary')
    assert.equal(response.status, 200)
    const summary = response.body as SummaryView
    assert.deepEqual(summary.totals, {
      limitAmount: 80,
      reservedAmount,
      settledAmount,
      reversedAmount: 0,
      availableAmount: 80 - reservedAmount - settledAmount,
    })
    return summary.reservations
  }
}

async function run(f: Live) {
  const balance = await budget(f)
  const confirm = (confirmedJobs = 8) =>
    f.post('/media/confirm', { turnKey, projectId: f.projectId, expectedVersion: 1, confirmedJobs })
  assert.equal((await confirm(4)).status, 400)
  assert.equal(f.sim.requests.length, 0)
  await balance(0, 0)
  f.sim.dropNextReceiptAfterPersist()
  const first = await confirm()
  assert.equal(first.status, 202, first.text)
  await balance(80, 0)
  const a = await finishFrame(f, 0)
  assert.equal(f.sim.submissionsFor(a.idempotencyKey)[0]?.status, 'dropped')
  await f.restart()
  f.sim.failNextLookup('404')
  assert.equal((await confirm()).status, 202)
  assert.equal(f.sim.executions.size, 1)
  // 先只找到原执行，尚无核实的实耗时不可按零结算，也不可另发下一帧。
  f.sim.setUsageTotals(a.executionId, [])
  assert.equal((await confirm()).status, 202)
  await balance(80, 0)
  assert.equal(f.sim.executions.size, 1)
  f.sim.setUsageTotals(a.executionId, [{ unit: 'compute_ms', measured: 3, estimated: null, unknownCount: 0 }])
  const next = await confirm()
  assert.equal(next.status, 202, next.text)
  await balance(70, 3)
  const b = await finishFrame(f, 1)
  const partial = await confirm()
  assert.equal(partial.status, 202, partial.text)
  assert.deepEqual(partial.body, {
    status: 'pending',
    result: { status: 'pending', action: 'tiles', maxJobs: 8, completedJobs: 2 },
  })
  await balance(60, 7)
  await f.restart()
  const done = await confirm()
  assert.equal(done.status, 200, done.text)
  const jobId = summaryOf(done.body, f.nodeId)
  assert.deepEqual((await confirm()).body, done.body)
  const reservations = await balance(0, 7)
  assert.equal(reservations.filter((r) => r.status === 'released').length, 6)
  for (const [i, job] of [a, b].entries()) {
    const rows = reservations.filter((r) => r.executionId === job.executionId)
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.usageId, job.usageId)
    assert.equal(rows[0]?.measuredQuantity, 3 + i)
    assert.equal(rows[0]?.settledAmount, 3 + i)
  }
  assert.equal(f.sim.requests.filter((r) => r.path === '/v2/media/frame-jobs').length, 2)
  assert.deepEqual(
    f.sim.requests
      .filter((r) => r.path === '/v2/executions/lookup')
      .map((r) => [(r.body as { idempotencyKey: string }).idempotencyKey, r.status]),
    [
      [a.idempotencyKey, 404],
      [a.idempotencyKey, 200],
    ],
  )
  return jobId
}

async function pageOf(f: Live, grantId: string, jobId: string, page: number) {
  const query = { turnKey: jobId, grantId, profileKey, page }
  const meta = await f.post('/media/result', query)
  assert.equal(meta.status, 200, meta.text)
  const file = await f.post('/media/file', query)
  assert.equal(file.status, 200)
  assert.equal(file.headers.get('content-type'), 'image/jpeg')
  assert.equal(file.headers.get('cache-control'), 'no-store')
  const sha256 = createHash('sha256').update(file.bytes).digest('hex')
  const frames = (page === 1 ? [0, 1] : [1, 1]).map((frameNumber) => ({
    frameNumber,
    pts: 100 + frameNumber * 200,
    firstPts: 100,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  }))
  assert.deepEqual(meta.body, {
    status: 'ok',
    file: { page, contentType: 'image/jpeg', width: 320, height: 123, sha256, byteSize: file.bytes.length },
    frames,
  })
  verifyPixels(file.bytes, page)
  return sha256
}

test('IC-010/013 宫格正式 HTTP 与 PG 恢复、跨页复用、Linux 排版及撤权', { timeout: 175000 }, async (t) => {
  const f = await gridLive(t)
  const before = await f.open()
  const grantId = await proposeMedia(f, turnKey, profileKey, spec, { maxJobs: 8, maxPages: 2 })
  const jobId = await run(f)
  await f.restart()
  assert.notEqual(await pageOf(f, grantId, jobId, 1), await pageOf(f, grantId, jobId, 2))
  const query = { grantId, turnKey: jobId, profileKey, page: 2 }
  const reads = f.h.platform.readGrants.length
  assert.equal((await f.post('/media/file', { ...query, page: 3 })).status, 400)
  for (const cookie of [f.viewer, f.member])
    assert.equal((await f.post('/media/file', query, cookie)).status, 403)
  assert.equal((await f.post('/grants/' + grantId + '/revoke', { expectedRevision: 1 })).status, 200)
  for (const page of [1, 2])
    for (const path of ['/media/file', '/media/result'])
      assert.equal((await f.post(path, { ...query, page })).status, 403)
  assert.equal(f.h.platform.readGrants.length, reads)
  assert.deepEqual((await f.open()).body, before.body)
})

function summaryOf(body: unknown, nodeId: string) {
  const { turnKey: jobId } = body as { turnKey: string }
  assert.match(jobId, /^media-[a-f0-9]{64}$/u)
  assert.deepEqual(body, {
    status: 'ok',
    turnKey: jobId,
    change: null,
    result: {
      status: 'succeeded',
      action: 'tiles',
      nodeId,
      jobId,
      maxJobs: 8,
      completedJobs: 2,
      pageCount: 2,
      data: { frameCount: 4, columns: 2, rows: 1, cell: 160, labelTime: true, truncated: true },
    },
  })
  return jobId
}
