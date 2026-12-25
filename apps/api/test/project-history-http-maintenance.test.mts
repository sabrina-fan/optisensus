import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { tamperHistoryOutputSha } from '../../../infrastructure/database/support/cy-008-test-db.mts'
import { assertEditError } from './support/edit-approval-http-flow.mts'
import { createProjectHistoryHttpHarness } from './support/project-history-http-env.mts'

const h = createProjectHistoryHttpHarness({
  batch: 'histmaint',
  label: '历史到期清理与恢复校验 API',
})

before(h.before)
after(h.after)

function projectDatabaseUrl(): string {
  return h.env().space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!
}

async function recycleForTest(fixture: Parameters<typeof h.request>[0], historyId: string): Promise<void> {
  await h.request(fixture, `/${historyId}/recycle`, { method: 'POST', body: { confirmed: true } })
}

test('恢复摘要不一致时明确拒绝，修正后可恢复', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histmismatch')
  await recycleForTest(fixture.target, entry.historyId)
  await tamperHistoryOutputSha(projectDatabaseUrl(), entry.historyId, 'b'.repeat(64))
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
    409,
    'HISTORY_DIGEST_MISMATCH',
  )
  const stillDeleted = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(stillDeleted.deleted, true)
  await tamperHistoryOutputSha(projectDatabaseUrl(), entry.historyId, final.outputSha256)
  const restored = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
  )
  assert.equal(restored.restored, true)
})

test('超过 60 天拒绝恢复并标记已过期不可恢复', async () => {
  const expired = await h.createFinalHistory('histexpired')
  await recycleForTest(expired.fixture.target, expired.entry.historyId)
  await h.backdateExpiry(expired.entry.historyId)
  const expiredRestore = await h.request(expired.fixture.target, `/${expired.entry.historyId}/restore`, {
    method: 'POST',
    body: {},
  })
  assertEditError(expiredRestore, 410, 'HISTORY_EXPIRED')
  assert.equal((expiredRestore.body as { message?: string }).message, '该成片已超过恢复期限')
  const detail = h.detailOf(await h.request(expired.fixture.target, `/${expired.entry.historyId}`))
  assert.equal(detail.expired, true)
  assert.equal(detail.restorable, false)
  assert.equal(detail.purged, false)
})

test('实际到期清理释放持有并拒绝已清理访问', async () => {
  const expired = await h.createFinalHistory('histpurge')
  const outputVersionId = expired.final.outputVersionId
  const holdId = `animation:${expired.final.renderId}`
  assert.ok(h.env().platform.activeHolds(outputVersionId).includes(holdId))
  await recycleForTest(expired.fixture.target, expired.entry.historyId)
  await h.backdateExpiry(expired.entry.historyId)

  const purgeBody = h.bodyOf(
    await h.request(expired.fixture.target, '/maintenance/purge', {
      method: 'POST',
      body: { limit: 20 },
    }),
  )
  assert.equal(purgeBody.retentionDays, 60)
  assert.equal(purgeBody.examined, 1)
  const purged = purgeBody.purged as { historyId: string; outcome: string; holdId: string | null }[]
  assert.equal(purged.length, 1)
  assert.equal(purged[0]?.historyId, expired.entry.historyId)
  assert.equal(purged[0]?.outcome, 'purged')
  assert.equal(purged[0]?.holdId, holdId)
  assert.equal(h.env().platform.activeHolds(outputVersionId).includes(holdId), false)
  const releaseEvents = h
    .env()
    .platform.holdEvents.filter((event) => event.action === 'release' && event.holderId === holdId)
  assert.equal(releaseEvents.length, 1)
  assert.equal(releaseEvents[0]?.outcome, 'released')

  const purgedDetail = h.detailOf(await h.request(expired.fixture.target, `/${expired.entry.historyId}`))
  assert.equal(purgedDetail.purged, true)
  assert.ok(purgedDetail.purgedAt)
  assertEditError(
    await h.request(expired.fixture.target, `/${expired.entry.historyId}/restore`, {
      method: 'POST',
      body: {},
    }),
    410,
    'HISTORY_PURGED',
  )
  const accessResponse = await h.request(expired.fixture.target, `/${expired.entry.historyId}/access`, {
    method: 'POST',
    body: { purpose: 'preview' },
  })
  assert.equal(accessResponse.status, 410, accessResponse.text)
  assert.equal(h.listOf(await h.request(expired.fixture.target)).total, 0)
  const deletedAfterPurge = h.listOf(await h.request(expired.fixture.target, '?deleted=1'))
  assert.equal(deletedAfterPurge.total, 1)
  assert.equal(deletedAfterPurge.entries[0]?.purged, true)
})

test('清理释放持有失败时保留记录供重试', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histretry')
  const holdId = `animation:${final.renderId}`
  await recycleForTest(fixture.target, entry.historyId)
  await h.backdateExpiry(entry.historyId)

  h.env().platform.failNext('release')
  const failedRun = h.bodyOf(
    await h.request(fixture.target, '/maintenance/purge', { method: 'POST', body: { limit: 10 } }),
  )
  const failed = failedRun.failed as { historyId: string; outcome: string; reason: string | null }[]
  assert.equal(failed.length, 1)
  assert.equal(failed[0]?.outcome, 'failed')
  assert.equal(typeof failed[0]?.reason, 'string')
  assert.equal((failedRun.purged as unknown[]).length, 0)
  const stillThere = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(stillThere.purged, false)
  assert.ok(h.env().platform.activeHolds(final.outputVersionId).includes(holdId))

  const retried = h.bodyOf(
    await h.request(fixture.target, '/maintenance/purge', { method: 'POST', body: { limit: 10 } }),
  )
  assert.equal((retried.purged as unknown[]).length, 1)
  assert.equal((retried.failed as unknown[]).length, 0)
  assert.equal(h.env().platform.activeHolds(final.outputVersionId).includes(holdId), false)
  assert.equal(h.detailOf(await h.request(fixture.target, `/${entry.historyId}`)).purged, true)
})

test('拒绝非法请求与越权项目访问', async () => {
  const { fixture, entry } = await h.createFinalHistory('histinvalid')
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/access`, {
      method: 'POST',
      body: { purpose: 'unknown' },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/access`, {
      method: 'POST',
      body: { purpose: 'preview', extra: true },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/references`, {
      method: 'POST',
      body: { holderId: '' },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/restore`, {
      method: 'POST',
      body: { unexpected: true },
    }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/references/missing/release`, {
      method: 'POST',
      body: {},
    }),
    404,
    'HISTORY_REFERENCE_NOT_FOUND',
  )
  assertEditError(
    await h.ctx().client.request('/v1/workbench/workspaces/missing/workbenches/cy/projects/missing/history', {
      cookie: fixture.target.group.account.cookie,
    }),
    403,
    'WORKBENCH_FORBIDDEN',
  )
})
