import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  HISTORY_RETENTION_DAYS,
  HISTORY_RETENTION_SECONDS,
  historyAccessState,
  historyDigestMatches,
  historyExpiredAt,
  historyIsRestorable,
  historyMatchesQuery,
  historyRetentionExpiry,
} from '../src/project-history/rules.ts'

const DELETED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2026-03-02T00:00:00.000Z'
const AFTER_60_DAYS = '2026-03-02T00:00:00.000Z'
const BEFORE_60_DAYS = '2026-03-01T23:59:59.999Z'
const DURING_60_DAYS = '2026-01-31T12:00:00.000Z'

test('回收后保留 60 天，按删除时间计算到期点且边界精确', () => {
  assert.equal(HISTORY_RETENTION_DAYS, 60)
  assert.equal(HISTORY_RETENTION_SECONDS, 60 * 24 * 60 * 60)
  assert.equal(historyRetentionExpiry(DELETED_AT), EXPIRES_AT)
  assert.equal(historyExpiredAt(EXPIRES_AT, new Date(BEFORE_60_DAYS)), false)
  assert.equal(historyExpiredAt(EXPIRES_AT, new Date(EXPIRES_AT)), true)
  assert.equal(historyExpiredAt(EXPIRES_AT, new Date('2026-03-02T00:00:00.001Z')), true)
  assert.equal(historyExpiredAt(null, new Date(AFTER_60_DAYS)), false)
})

test('恢复边界与到期清理条件区分未删除、可恢复、过期和已清理', () => {
  assert.equal(
    historyIsRestorable({ deletedAt: null, expiresAt: null, purgedAt: null }, new Date(AFTER_60_DAYS)),
    true,
  )
  assert.equal(
    historyIsRestorable(
      { deletedAt: DELETED_AT, expiresAt: EXPIRES_AT, purgedAt: null },
      new Date(DURING_60_DAYS),
    ),
    true,
  )
  assert.equal(
    historyIsRestorable(
      { deletedAt: DELETED_AT, expiresAt: EXPIRES_AT, purgedAt: null },
      new Date(BEFORE_60_DAYS),
    ),
    true,
  )
  assert.equal(
    historyIsRestorable(
      { deletedAt: DELETED_AT, expiresAt: EXPIRES_AT, purgedAt: null },
      new Date(AFTER_60_DAYS),
    ),
    false,
  )
  assert.equal(
    historyIsRestorable(
      { deletedAt: DELETED_AT, expiresAt: EXPIRES_AT, purgedAt: AFTER_60_DAYS },
      new Date(DURING_60_DAYS),
    ),
    false,
  )
})

test('访问链接校验优先拒绝到期清理、回收、撤权和过期', () => {
  const live = { deletedAt: null, expiresAt: null, purgedAt: null }
  const validGrant = { expiresAt: DURING_60_DAYS, revokedAt: null }
  assert.equal(historyAccessState(validGrant, live, new Date(DELETED_AT)), 'ok')
  assert.equal(
    historyAccessState({ ...validGrant, revokedAt: DELETED_AT }, live, new Date(DELETED_AT)),
    'revoked',
  )
  assert.equal(historyAccessState(validGrant, live, new Date(DURING_60_DAYS)), 'expired')
  assert.equal(
    historyAccessState(
      validGrant,
      { deletedAt: DELETED_AT, expiresAt: EXPIRES_AT, purgedAt: null },
      new Date(DURING_60_DAYS),
    ),
    'recycled',
  )
  assert.equal(
    historyAccessState(
      validGrant,
      { deletedAt: DELETED_AT, expiresAt: EXPIRES_AT, purgedAt: EXPIRES_AT },
      new Date(DURING_60_DAYS),
    ),
    'purged',
  )
  assert.equal(historyAccessState(validGrant, live, new Date(EXPIRES_AT)), 'expired')
})

test('恢复比对原片摘要与大小，任一不一致即拒绝', () => {
  const original = { sha256: 'a'.repeat(64), byteSize: 2048 }
  assert.equal(historyDigestMatches(original, { sha256: 'a'.repeat(64), byteSize: 2048 }), true)
  assert.equal(historyDigestMatches(original, { sha256: 'b'.repeat(64), byteSize: 2048 }), false)
  assert.equal(historyDigestMatches(original, { sha256: 'a'.repeat(64), byteSize: 2047 }), false)
})

test('历史检索支持标题/风格/分类/文件名与精确版本过滤', () => {
  const entry = {
    title: '公园导览成片',
    styleName: '索引看板风格',
    category: '排版成片',
    fileName: 'park-guide-v1.mp4',
    versionNo: 1,
  }
  assert.equal(historyMatchesQuery(entry, '', undefined), true)
  assert.equal(historyMatchesQuery(entry, '公园', undefined), true)
  assert.equal(historyMatchesQuery(entry, '索引看板', undefined), true)
  assert.equal(historyMatchesQuery(entry, '排版成片', undefined), true)
  assert.equal(historyMatchesQuery(entry, 'PARK-GUIDE', undefined), true)
  assert.equal(historyMatchesQuery(entry, '不存在', undefined), false)
  assert.equal(historyMatchesQuery(entry, '', 1), true)
  assert.equal(historyMatchesQuery(entry, '', 2), false)
  assert.equal(historyMatchesQuery(entry, '公园 导览', undefined), true)
  assert.equal(historyMatchesQuery(entry, '公园 不存在', undefined), false)
})
