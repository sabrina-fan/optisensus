import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type HistoryAccessGrant,
  historyAccessAfterMutation,
  historyExpiryFact,
  historyPresentedAccess,
} from '../lib/project-history-model.ts'
import type { ProjectHistoryAccess } from '../lib/project-history-types.ts'

const NOW = new Date('2026-06-01T00:00:00.000Z')
const LIVE_UNTIL = '2026-06-01T00:10:00.000Z'
const EXPIRES_AT = '2026-08-01T00:00:00.000Z'

const liveEntry = { deleted: false, purged: false, historyId: 'phv_1', updatedAt: '2026-05-31T00:00:00.000Z' }

function grant(overrides: Partial<ProjectHistoryAccess> = {}): HistoryAccessGrant {
  return {
    historyUpdatedAt: liveEntry.updatedAt,
    grantId: 'pha_1',
    historyId: 'phv_1',
    versionNo: 1,
    purpose: 'preview',
    url: '/api/workbench/workspaces/ws/workbenches/cy/projects/prj/history/access/pha_1',
    apiPath: '/v1/workbench/workspaces/ws/workbenches/cy/projects/prj/history/access/pha_1',
    method: 'GET',
    expiresAt: LIVE_UNTIL,
    expiresInSeconds: 600,
    fileName: 'park-guide.mp4',
    outputSha256: 'a'.repeat(64),
    outputBytes: 2048,
    revokedAt: null,
    ...overrides,
  }
}

test('有效且未过期的访问链接可以展示', () => {
  const live = grant()
  assert.equal(historyPresentedAccess(liveEntry, live, NOW), live)
})

test('回收区、已清理、已撤销或已过期的链接不再展示，即使缓存仍标成未撤销', () => {
  const stale = grant({ revokedAt: null })
  assert.equal(historyPresentedAccess({ ...liveEntry, deleted: true }, stale, NOW), undefined)
  assert.equal(historyPresentedAccess({ ...liveEntry, purged: true }, stale, NOW), undefined)
  assert.equal(
    historyPresentedAccess(liveEntry, grant({ revokedAt: '2026-06-01T00:00:00.000Z' }), NOW),
    undefined,
  )
  assert.equal(historyPresentedAccess(liveEntry, grant({ expiresAt: NOW.toISOString() }), NOW), undefined)
  assert.equal(historyPresentedAccess(liveEntry, undefined, NOW), undefined)
})

test('移入回收区或从回收区恢复后，丢弃该版本回收前的访问链接并保留其他版本', () => {
  const current = grant()
  const other = grant({ grantId: 'pha_2', historyId: 'phv_2', purpose: 'download' })
  const cache = { phv_1: current, phv_2: other }
  const afterRecycle = historyAccessAfterMutation(cache, 'phv_1')
  assert.equal(afterRecycle.phv_1, undefined)
  assert.equal(afterRecycle.phv_2, other)
  const restoredEntry = { ...liveEntry, updatedAt: NOW.toISOString() }
  assert.equal(historyPresentedAccess(restoredEntry, current, NOW), undefined)
  assert.equal(historyPresentedAccess(liveEntry, other, NOW), undefined)
  assert.equal(historyPresentedAccess(restoredEntry, afterRecycle.phv_1, NOW), undefined)
  const afterRestore = historyAccessAfterMutation({ phv_1: current, phv_2: other }, 'phv_1')
  assert.equal(afterRestore.phv_1, undefined)
  assert.equal(afterRestore.phv_2, other)
  assert.equal(historyAccessAfterMutation(afterRestore, 'phv_missing'), afterRestore)
})

test('未删除的成片不开始 60 天清理，删除后才显示到期时间', () => {
  const active = historyExpiryFact({
    purged: false,
    purgedAt: null,
    deleted: false,
    expiresAt: null,
  })
  assert.match(active, /尚未开始/)
  assert.doesNotMatch(active, /满 60 天后清理/)
  const deleted = historyExpiryFact({
    purged: false,
    purgedAt: null,
    deleted: true,
    expiresAt: EXPIRES_AT,
  })
  assert.match(deleted, /2026-08-01/)
  assert.match(deleted, /到期/)
  assert.equal(
    historyExpiryFact({
      purged: true,
      purgedAt: EXPIRES_AT,
      deleted: true,
      expiresAt: EXPIRES_AT,
    }),
    `已到期清理（${deleted}）`,
  )
})
