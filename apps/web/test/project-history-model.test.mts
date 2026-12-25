import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  HISTORY_RETENTION_DAYS,
  historyDeleteConfirmText,
  historyExpiryLabel,
  historyRestoreStateLabel,
  historyRetentionHint,
  historyVersionLabel,
  parseProjectHistoryDetailPayload,
  parseProjectHistoryListPayload,
  parseProjectHistoryPurgePayload,
} from '../lib/project-history-model.ts'

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const DELETED_AT = '2026-01-02T00:00:00.000Z'
const EXPIRES_AT = '2026-03-03T00:00:00.000Z'
const SHA = 'a'.repeat(64)

function entryOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    historyId: 'phv_1',
    versionNo: 1,
    title: '公园导览成片',
    styleName: '索引看板风格',
    category: '排版成片',
    fileName: 'park-guide.mp4',
    outputSha256: SHA,
    outputBytes: 2048,
    width: 160,
    height: 90,
    fps: 2,
    frames: 20,
    durationSeconds: 10,
    sourceEditId: 'eda_1',
    sourceFlowVersion: 3,
    sourceApprovalId: 'eap_1',
    renderId: 'anr_1',
    deleted: false,
    deletedAt: null,
    expiresAt: null,
    expired: false,
    restorable: true,
    purged: false,
    purgedAt: null,
    activeReferenceCount: 0,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  }
}

function listPayload(entry: Record<string, unknown>, deleted = false): Record<string, unknown> {
  return {
    status: 'ok',
    history: {
      retentionDays: 60,
      deleted,
      query: '',
      version: null,
      total: 1,
      offset: 0,
      nextOffset: null,
      entries: [entry],
    },
  }
}

test('历史模型解析列表与详情并保留 60 天回收提示', () => {
  const parsed = parseProjectHistoryListPayload(listPayload(entryOf()))
  assert.ok(parsed)
  assert.equal(parsed.retentionDays, HISTORY_RETENTION_DAYS)
  assert.equal(parsed.entries.length, 1)
  assert.equal(parsed.entries[0]?.versionNo, 1)
  assert.equal(parsed.entries[0]?.outputSha256, SHA)
  assert.equal(historyVersionLabel(parsed.entries[0]!), 'V1 · 公园导览成片')
  assert.match(historyRetentionHint(60), /60 天/u)
  assert.match(historyDeleteConfirmText(parsed.entries[0]!), /可在「已删除」中恢复/u)
  assert.match(historyDeleteConfirmText(parsed.entries[0]!), /满 60 天后会永久删除/u)
  const detail = parseProjectHistoryDetailPayload({
    status: 'ok',
    history: { ...entryOf({ deleted: true, deletedAt: DELETED_AT, expiresAt: EXPIRES_AT }), references: [] },
  })
  assert.ok(detail)
  assert.equal(detail.references.length, 0)
  assert.equal(detail.expiresAt, EXPIRES_AT)
})

test('有效、到期与已清理状态显示不同的恢复提示', () => {
  const active = parseProjectHistoryDetailPayload({
    status: 'ok',
    history: { ...entryOf(), references: [] },
  })
  assert.ok(active)
  assert.equal(historyRestoreStateLabel(active, new Date('2026-02-01T00:00:00.000Z')), '未删除')
  const restorable = { ...active, deleted: true, deletedAt: DELETED_AT, expiresAt: EXPIRES_AT }
  assert.equal(historyRestoreStateLabel(restorable, new Date('2026-02-01T00:00:00.000Z')), '可恢复')
  assert.equal(historyRestoreStateLabel(restorable, new Date(EXPIRES_AT)), '已到期，等待清理')
  assert.match(historyExpiryLabel(EXPIRES_AT), /2026-03-03/u)
  const purged = { ...restorable, purged: true, purgedAt: EXPIRES_AT }
  assert.equal(historyRestoreStateLabel(purged, new Date('2026-02-01T00:00:00.000Z')), '已到期清理')
})

test('历史响应解析拒绝缺失摘要或未知状态的数据', () => {
  assert.equal(parseProjectHistoryListPayload(listPayload(entryOf({ outputSha256: 'bad' }))), undefined)
  assert.equal(parseProjectHistoryListPayload(listPayload(entryOf({ deleted: 'yes' }))), undefined)
  assert.equal(parseProjectHistoryListPayload({ status: 'ok', history: { retentionDays: 60 } }), undefined)
  assert.equal(
    parseProjectHistoryDetailPayload({ status: 'ok', history: { ...entryOf(), references: [{ id: 'x' }] } }),
    undefined,
  )
})

test('到期清理响应解析清理、引用保护与失败结果', () => {
  const outcome = {
    historyId: 'phv_1',
    versionNo: 1,
    title: '公园导览成片',
    outcome: 'protected',
    activeReferenceCount: 2,
    holdId: null,
    reason: 'active_references',
  }
  const purged = parseProjectHistoryPurgePayload({
    status: 'ok',
    now: EXPIRES_AT,
    retentionDays: 60,
    examined: 2,
    purged: [{ ...outcome, outcome: 'purged', activeReferenceCount: 0, reason: null }],
    protected: [outcome],
    failed: [],
    outcomes: [outcome],
  })
  assert.ok(purged)
  assert.equal(purged.retentionDays, 60)
  assert.equal(purged.protected[0]?.activeReferenceCount, 2)
  assert.equal(parseProjectHistoryPurgePayload({ status: 'ok', retentionDays: 60 }), undefined)
})
