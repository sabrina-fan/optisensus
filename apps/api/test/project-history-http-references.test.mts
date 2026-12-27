import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createProjectHistoryHttpHarness,
  type HistoryReferenceView,
} from './support/project-history-http-env.mts'

const h = createProjectHistoryHttpHarness({
  batch: 'histrefs',
  label: '历史引用保护 API',
})

before(h.before)
after(h.after)

async function attachReference(
  target: Parameters<typeof h.request>[0],
  historyId: string,
  holderId: string,
): Promise<Record<string, unknown>> {
  return h.bodyOf(
    await h.request(target, `/${historyId}/references`, {
      method: 'POST',
      body: { holderId },
    }),
    201,
  )
}

test('历史引用幂等创建并计入活动引用数', async () => {
  const { fixture, entry } = await h.createFinalHistory('histref')
  const created = await attachReference(fixture.target, entry.historyId, 'history-ref-holder')
  assert.equal(created.created, true)
  const reference = created.reference as HistoryReferenceView
  assert.equal(reference.state, 'active')
  assert.equal(reference.holderId, 'history-ref-holder')
  assert.equal(created.activeReferenceCount, 1)
  const repeated = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/references`, {
      method: 'POST',
      body: { holderId: 'history-ref-holder' },
    }),
  )
  assert.equal(repeated.created, false)
  assert.equal((repeated.reference as HistoryReferenceView).referenceId, reference.referenceId)
  assert.equal(repeated.activeReferenceCount, 1)

  const detail = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(detail.activeReferenceCount, 1)
  assert.equal(detail.references.length, 1)
})

test('仍被引用的历史版本到期清理时受保护', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histprotected')
  const holdId = `animation:${final.renderId}`
  assert.ok(h.env().platform.activeHolds(final.outputVersionId).includes(holdId))
  await attachReference(fixture.target, entry.historyId, 'history-ref-holder')
  await h.request(fixture.target, `/${entry.historyId}/recycle`, {
    method: 'POST',
    body: { confirmed: true },
  })
  await h.backdateExpiry(entry.historyId)
  const deleted = h.listOf(await h.request(fixture.target, '?deleted=1'))
  assert.equal(deleted.entries[0]?.purged, false)
  assert.equal(deleted.entries[0]?.activeReferenceCount, 1)
  assert.ok(h.env().platform.isHeld(final.outputVersionId, holdId))
  const protectedRun = h.bodyOf(
    await h.request(fixture.target, '/maintenance/purge', { method: 'POST', body: { limit: 20 } }),
  )
  const protectedEntries = protectedRun.protected as {
    historyId: string
    outcome: string
    activeReferenceCount: number
  }[]
  assert.equal(protectedEntries.length, 1)
  assert.equal(protectedEntries[0]?.historyId, entry.historyId)
  assert.equal(protectedEntries[0]?.outcome, 'protected')
  assert.equal(protectedEntries[0]?.activeReferenceCount, 1)
  assert.equal((protectedRun.purged as unknown[]).length, 0)
  assert.ok(h.env().platform.activeHolds(final.outputVersionId).includes(holdId))
  assert.equal(h.detailOf(await h.request(fixture.target, `/${entry.historyId}`)).purged, false)
})

test('释放引用后可重复释放并在到期后清理', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histrelease')
  const holdId = `animation:${final.renderId}`
  const created = await attachReference(fixture.target, entry.historyId, 'release-holder')
  const reference = created.reference as HistoryReferenceView
  await h.request(fixture.target, `/${entry.historyId}/recycle`, {
    method: 'POST',
    body: { confirmed: true },
  })
  await h.backdateExpiry(entry.historyId)

  const released = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/references/${reference.referenceId}/release`, {
      method: 'POST',
      body: {},
    }),
  )
  const releasedRef = released.reference as HistoryReferenceView
  assert.equal(releasedRef.state, 'released')
  assert.ok(releasedRef.releasedAt)
  assert.equal(released.activeReferenceCount, 0)
  const repeatedRelease = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/references/${reference.referenceId}/release`, {
      method: 'POST',
      body: {},
    }),
  )
  assert.equal(repeatedRelease.activeReferenceCount, 0)
  assert.equal((repeatedRelease.reference as HistoryReferenceView).releasedAt, releasedRef.releasedAt)

  const purgedRun = h.bodyOf(
    await h.request(fixture.target, '/maintenance/purge', { method: 'POST', body: { limit: 20 } }),
  )
  assert.equal((purgedRun.purged as unknown[]).length, 1)
  assert.equal((purgedRun.protected as unknown[]).length, 0)
  assert.equal(h.env().platform.activeHolds(final.outputVersionId).includes(holdId), false)
  assert.equal(h.detailOf(await h.request(fixture.target, `/${entry.historyId}`)).purged, true)
})
