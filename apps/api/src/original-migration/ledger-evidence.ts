import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  evidenceOf,
  nullableString,
  numberOf,
  rollbackResultOf,
  stringOf,
  withTransaction,
  type Row,
} from './ledger-schema.ts'
import type { RollbackResult, TargetEvidence } from './types.ts'

export function claimLease(
  db: DatabaseSync,
  input: { batchId: string; itemKey: string; owner: string; ttlMs: number },
): string | null {
  const now = Date.now()
  const token = randomUUID()
  const existing = db
    .prepare('SELECT owner, token, expires_at FROM [leases] WHERE batch_id = ? AND item_key = ?')
    .get(input.batchId, input.itemKey) as Row | undefined
  if (
    existing !== undefined &&
    numberOf(existing, 'expires_at') > now &&
    stringOf(existing, 'owner') !== input.owner
  ) {
    return null
  }
  db.prepare(
    `INSERT INTO [leases] (batch_id, item_key, owner, token, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(batch_id, item_key) DO UPDATE /* local sqlite upsert */ SET owner=excluded.owner, token=excluded.token,
       expires_at=excluded.expires_at, updated_at=excluded.updated_at`,
  ).run(input.batchId, input.itemKey, input.owner, token, now + input.ttlMs, new Date(now).toISOString())
  return token
}

export function releaseLease(db: DatabaseSync, batchId: string, itemKey: string, token: string): void {
  db.prepare('DELETE FROM [leases] WHERE batch_id = ? AND item_key = ? AND token = ?').run(
    batchId,
    itemKey,
    token,
  )
}

export function recordTargetEvidence(
  db: DatabaseSync,
  input: {
    batchId: string
    targetKind: string
    targetId: string
    fingerprint: string
    sourceDigest: string
    capturedAt: string
  },
): void {
  withTransaction(db, () => {
    db.prepare('DELETE FROM [rollback_results] WHERE batch_id = ? AND target_kind = ? AND target_id = ?').run(
      input.batchId,
      input.targetKind,
      input.targetId,
    )
    db.prepare(
      `INSERT INTO [rollback_evidence]
        (batch_id, target_kind, target_id, fingerprint, source_digest, captured_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(batch_id, target_kind, target_id) DO UPDATE /* local sqlite upsert */ SET
         fingerprint=excluded.fingerprint,
         source_digest=excluded.source_digest,
         captured_at=excluded.captured_at`,
    ).run(
      input.batchId,
      input.targetKind,
      input.targetId,
      input.fingerprint,
      input.sourceDigest,
      input.capturedAt,
    )
  })
}

export function targetEvidence(
  db: DatabaseSync,
  batchId: string,
  targetKind: string,
  targetId: string,
): TargetEvidence | null {
  const row = db
    .prepare(
      `SELECT * FROM [rollback_evidence]
       WHERE batch_id = ? AND target_kind = ? AND target_id = ?`,
    )
    .get(batchId, targetKind, targetId) as Row | undefined
  return row === undefined ? null : evidenceOf(row)
}

export function listTargetEvidence(db: DatabaseSync, batchId: string): TargetEvidence[] {
  return (
    db
      .prepare(
        `SELECT * FROM [rollback_evidence] WHERE batch_id = ?
         ORDER BY target_kind, target_id`,
      )
      .all(batchId) as Row[]
  ).map(evidenceOf)
}

export function recordRollbackResult(
  db: DatabaseSync,
  input: {
    batchId: string
    targetKind: string
    targetId: string
    status: RollbackResult['status']
    reasonCodes: readonly string[]
  },
): void {
  db.prepare(
    `INSERT INTO [rollback_results]
      (batch_id, target_kind, target_id, status, reason_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(batch_id, target_kind, target_id) DO UPDATE /* local sqlite upsert */ SET
       status=excluded.status, reason_json=excluded.reason_json`,
  ).run(
    input.batchId,
    input.targetKind,
    input.targetId,
    input.status,
    JSON.stringify(input.reasonCodes),
    new Date().toISOString(),
  )
}

export function rollbackResult(
  db: DatabaseSync,
  batchId: string,
  targetKind: string,
  targetId: string,
): RollbackResult | null {
  const row = db
    .prepare(
      `SELECT * FROM [rollback_results]
       WHERE batch_id = ? AND target_kind = ? AND target_id = ?`,
    )
    .get(batchId, targetKind, targetId) as Row | undefined
  return row === undefined ? null : rollbackResultOf(row)
}

export function checkpoint(
  db: DatabaseSync,
  input: {
    batchId: string
    itemKey: string
    stage: string
    state: string
    detail: Readonly<Record<string, unknown>>
  },
): void {
  db.prepare(
    `INSERT INTO [checkpoints] (batch_id, item_key, stage, state, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    input.batchId,
    input.itemKey,
    input.stage,
    input.state,
    JSON.stringify(input.detail),
    new Date().toISOString(),
  )
}

export function audit(
  db: DatabaseSync,
  input: {
    batchId: string
    event: string
    sourceKey: string | null
    detail: Readonly<Record<string, unknown>>
  },
): void {
  db.prepare(
    `INSERT INTO [audit_events] (batch_id, event, source_key, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(input.batchId, input.event, input.sourceKey, JSON.stringify(input.detail), new Date().toISOString())
}

export function listAudit(
  db: DatabaseSync,
  batchId: string,
): { event: string; sourceKey: string | null; detail: unknown; createdAt: string }[] {
  const rows = db.prepare('SELECT * FROM [audit_events] WHERE batch_id = ? ORDER BY id').all(batchId) as Row[]
  return rows.map((row) => ({
    event: stringOf(row, 'event'),
    sourceKey: nullableString(row, 'source_key'),
    detail: JSON.parse(stringOf(row, 'detail_json')) as unknown,
    createdAt: stringOf(row, 'created_at'),
  }))
}
