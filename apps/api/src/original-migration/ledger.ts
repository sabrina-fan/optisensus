import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sqliteMainTables } from './local-sqlite.ts'
import type {
  ArtifactRecord,
  BatchRecord,
  BatchStatus,
  MigrationDisposition,
  MigrationFileReport,
  MigrationMappingReport,
  MigrationSourceKind,
  MigrationTargetStatus,
  MigrationUnitReport,
  RollbackResult,
  StoredItem,
  StoredMapping,
  TargetEvidence,
} from './types.ts'

type Row = Record<string, unknown>

const SCHEMA: readonly (readonly [string, string])[] = [
  [
    'batches',
    `CREATE TABLE [batches] (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  owner_namespace TEXT NOT NULL,
  user_id TEXT NOT NULL,
  scope_fingerprint TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  ],
  [
    'items',
    `CREATE TABLE [items] (
  batch_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  digest TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  extension TEXT NOT NULL,
  disposition TEXT NOT NULL,
  reason_json TEXT NOT NULL,
  artifact_kind TEXT NOT NULL,
  target_kind TEXT,
  target_id TEXT,
  error_code TEXT,
  PRIMARY KEY (batch_id, source_key)
)`,
  ],
  [
    'mappings',
    `CREATE TABLE [mappings] (
  batch_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (batch_id, source_key, target_kind, target_id)
)`,
  ],
  [
    'artifacts',
    `CREATE TABLE [artifacts] (
  digest TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL,
  storage_kind TEXT NOT NULL,
  credential_bearing INTEGER NOT NULL
)`,
  ],
  [
    'units',
    `CREATE TABLE [units] (
  batch_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  report_json TEXT NOT NULL,
  PRIMARY KEY (batch_id, unit_id)
)`,
  ],
  [
    'checkpoints',
    `CREATE TABLE [checkpoints] (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  stage TEXT NOT NULL,
  state TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  created_at TEXT NOT NULL
)`,
  ],
  [
    'audit_events',
    `CREATE TABLE [audit_events] (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL,
  event TEXT NOT NULL,
  source_key TEXT,
  detail_json TEXT NOT NULL,
  created_at TEXT NOT NULL
)`,
  ],
  [
    'leases',
    `CREATE TABLE [leases] (
  batch_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  owner TEXT NOT NULL,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (batch_id, item_key)
)`,
  ],
  [
    'rollback_evidence',
    `CREATE TABLE [rollback_evidence] (
  batch_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (batch_id, target_kind, target_id)
)`,
  ],
  [
    'rollback_results',
    `CREATE TABLE [rollback_results] (
  batch_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (batch_id, target_kind, target_id)
)`,
  ],
]

function stringOf(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`ledger field ${key} is invalid`)
  return value
}

function nullableString(row: Row, key: string): string | null {
  const value = row[key]
  return typeof value === 'string' ? value : null
}

function numberOf(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'number') return value
  throw new Error(`ledger field ${key} is invalid`)
}

function stringsOf(json: string): string[] {
  const parsed = JSON.parse(json) as unknown
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
}

function itemOf(row: Row): StoredItem {
  return {
    batchId: stringOf(row, 'batch_id'),
    sourceKey: stringOf(row, 'source_key'),
    kind: stringOf(row, 'kind') as MigrationSourceKind,
    digest: stringOf(row, 'digest'),
    bytes: numberOf(row, 'bytes'),
    extension: stringOf(row, 'extension'),
    disposition: stringOf(row, 'disposition') as MigrationDisposition,
    reasonCodes: stringsOf(stringOf(row, 'reason_json')),
    artifactKind: stringOf(row, 'artifact_kind') as StoredItem['artifactKind'],
    targetKind: nullableString(row, 'target_kind'),
    targetId: nullableString(row, 'target_id'),
    errorCode: nullableString(row, 'error_code'),
  }
}

function mappingOf(row: Row): StoredMapping {
  return {
    batchId: stringOf(row, 'batch_id'),
    sourceKey: stringOf(row, 'source_key'),
    sourceKind: stringOf(row, 'source_kind') as MigrationSourceKind,
    sourceDigest: stringOf(row, 'source_digest'),
    targetKind: stringOf(row, 'target_kind'),
    targetId: stringOf(row, 'target_id'),
    status: stringOf(row, 'status') as MigrationTargetStatus,
    reasonCodes: stringsOf(stringOf(row, 'reason_json')),
    createdAt: stringOf(row, 'created_at'),
  }
}

function artifactOf(row: Row): ArtifactRecord {
  return {
    digest: stringOf(row, 'digest'),
    bytes: numberOf(row, 'bytes'),
    storageKind: stringOf(row, 'storage_kind') as ArtifactRecord['storageKind'],
    credentialBearing: numberOf(row, 'credential_bearing') === 1,
  }
}

function evidenceOf(row: Row): TargetEvidence {
  return {
    batchId: stringOf(row, 'batch_id'),
    targetKind: stringOf(row, 'target_kind'),
    targetId: stringOf(row, 'target_id'),
    fingerprint: stringOf(row, 'fingerprint'),
    sourceDigest: stringOf(row, 'source_digest'),
    capturedAt: stringOf(row, 'captured_at'),
  }
}

function rollbackResultOf(row: Row): RollbackResult {
  return {
    batchId: stringOf(row, 'batch_id'),
    targetKind: stringOf(row, 'target_kind'),
    targetId: stringOf(row, 'target_id'),
    status: stringOf(row, 'status') as RollbackResult['status'],
    reasonCodes: stringsOf(stringOf(row, 'reason_json')),
    createdAt: stringOf(row, 'created_at'),
  }
}

export class MigrationLedger {
  private readonly db: DatabaseSync

  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    const existing = sqliteMainTables(this.db)
    for (const [name, sql] of SCHEMA) if (!existing.has(name)) this.db.exec(sql)
    const batchColumns = this.db.prepare('PRAGMA table_info([batches])').all() as Row[]
    if (!batchColumns.some((row) => row.name === 'scope_fingerprint')) {
      this.db.exec('ALTER TABLE [batches] ADD COLUMN [scope_fingerprint] TEXT')
    }
  }

  close(): void {
    this.db.close()
  }

  transaction<T>(action: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = action()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  createBatch(input: {
    id: string
    sourceDigest: string
    workspaceId: string
    ownerNamespace: string
    userId: string
    scopeFingerprint: string
  }): BatchRecord {
    const now = new Date().toISOString()
    this.db
      .prepare(
        `INSERT INTO [batches]
          (id, status, source_digest, workspace_id, owner_namespace, user_id, scope_fingerprint,
           created_at, updated_at)
         VALUES (?, 'planned', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.sourceDigest,
        input.workspaceId,
        input.ownerNamespace,
        input.userId,
        input.scopeFingerprint,
        now,
        now,
      )
    return this.getBatch(input.id)!
  }

  getBatch(id: string): BatchRecord | null {
    const row = this.db.prepare('SELECT * FROM [batches] WHERE id = ?').get(id) as Row | undefined
    if (row === undefined) return null
    return {
      id: stringOf(row, 'id'),
      status: stringOf(row, 'status') as BatchStatus,
      sourceDigest: stringOf(row, 'source_digest'),
      workspaceId: stringOf(row, 'workspace_id'),
      ownerNamespace: stringOf(row, 'owner_namespace'),
      userId: stringOf(row, 'user_id'),
      scopeFingerprint: nullableString(row, 'scope_fingerprint'),
      createdAt: stringOf(row, 'created_at'),
      updatedAt: stringOf(row, 'updated_at'),
    }
  }

  setBatchStatus(id: string, status: BatchStatus): void {
    this.db
      .prepare('UPDATE [batches] SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id)
  }

  replacePlan(input: {
    batchId: string
    files: readonly MigrationFileReport[]
    artifacts: readonly ArtifactRecord[]
  }): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM [items] WHERE batch_id = ?').run(input.batchId)
      this.db.prepare('DELETE FROM [mappings] WHERE batch_id = ?').run(input.batchId)
      const insertArtifact = this.db.prepare(
        `INSERT INTO [artifacts] (digest, bytes, storage_kind, credential_bearing)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(digest) DO UPDATE /* local sqlite upsert */ SET bytes=excluded.bytes, storage_kind=excluded.storage_kind,
           credential_bearing=excluded.credential_bearing`,
      )
      for (const artifact of input.artifacts) {
        insertArtifact.run(
          artifact.digest,
          artifact.bytes,
          artifact.storageKind,
          artifact.credentialBearing ? 1 : 0,
        )
      }
      const insertItem = this.db.prepare(
        `INSERT INTO [items]
          (batch_id, source_key, kind, digest, bytes, extension, disposition, reason_json, artifact_kind,
           target_kind, target_id, error_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`,
      )
      for (const file of input.files) {
        insertItem.run(
          input.batchId,
          file.sourceKey,
          file.kind,
          file.digest,
          file.bytes,
          file.extension,
          file.disposition,
          JSON.stringify(file.reasonCodes),
          file.artifactKind,
        )
      }
    })
  }

  recordArtifacts(artifacts: readonly ArtifactRecord[]): void {
    const insertArtifact = this.db.prepare(
      `INSERT INTO [artifacts] (digest, bytes, storage_kind, credential_bearing)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(digest) DO UPDATE /* local sqlite upsert */ SET
         bytes=excluded.bytes,
         storage_kind=CASE
           WHEN [artifacts].storage_kind = 'quarantine' OR excluded.storage_kind = 'quarantine' THEN 'quarantine'
           ELSE excluded.storage_kind
         END,
         credential_bearing=MAX([artifacts].credential_bearing, excluded.credential_bearing)`,
    )
    for (const artifact of artifacts) {
      insertArtifact.run(
        artifact.digest,
        artifact.bytes,
        artifact.storageKind,
        artifact.credentialBearing ? 1 : 0,
      )
    }
  }

  claimLease(input: { batchId: string; itemKey: string; owner: string; ttlMs: number }): string | null {
    const now = Date.now()
    const token = randomUUID()
    const existing = this.db
      .prepare('SELECT owner, token, expires_at FROM [leases] WHERE batch_id = ? AND item_key = ?')
      .get(input.batchId, input.itemKey) as Row | undefined
    if (
      existing !== undefined &&
      numberOf(existing, 'expires_at') > now &&
      stringOf(existing, 'owner') !== input.owner
    ) {
      return null
    }
    this.db
      .prepare(
        `INSERT INTO [leases] (batch_id, item_key, owner, token, expires_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(batch_id, item_key) DO UPDATE /* local sqlite upsert */ SET owner=excluded.owner, token=excluded.token,
           expires_at=excluded.expires_at, updated_at=excluded.updated_at`,
      )
      .run(input.batchId, input.itemKey, input.owner, token, now + input.ttlMs, new Date(now).toISOString())
    return token
  }

  releaseLease(batchId: string, itemKey: string, token: string): void {
    this.db
      .prepare('DELETE FROM [leases] WHERE batch_id = ? AND item_key = ? AND token = ?')
      .run(batchId, itemKey, token)
  }

  updateItem(input: {
    batchId: string
    sourceKey: string
    disposition: MigrationDisposition
    reasonCodes: readonly string[]
    targetKind?: string
    targetId?: string
    errorCode?: string
  }): void {
    this.db
      .prepare(
        `UPDATE [items] SET disposition = ?, reason_json = ?, target_kind = COALESCE(?, target_kind),
           target_id = COALESCE(?, target_id), error_code = ?
         WHERE batch_id = ? AND source_key = ?`,
      )
      .run(
        input.disposition,
        JSON.stringify(input.reasonCodes),
        input.targetKind ?? null,
        input.targetId ?? null,
        input.errorCode ?? null,
        input.batchId,
        input.sourceKey,
      )
  }

  updateItemArtifact(input: {
    batchId: string
    sourceKey: string
    artifactKind: MigrationFileReport['artifactKind']
  }): void {
    this.db
      .prepare('UPDATE [items] SET artifact_kind = ? WHERE batch_id = ? AND source_key = ?')
      .run(input.artifactKind, input.batchId, input.sourceKey)
  }

  recordMapping(input: { batchId: string; mapping: MigrationMappingReport }): void {
    this.db
      .prepare(
        `INSERT INTO [mappings]
          (batch_id, source_key, source_kind, source_digest, target_kind, target_id, status, reason_json,
           created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(batch_id, source_key, target_kind, target_id) DO UPDATE /* local sqlite upsert */ SET
           status=CASE WHEN [mappings].status = 'created' THEN 'created' ELSE excluded.status END,
           reason_json=excluded.reason_json`,
      )
      .run(
        input.batchId,
        input.mapping.sourceKey,
        input.mapping.sourceKind,
        input.mapping.sourceDigest,
        input.mapping.targetKind,
        input.mapping.targetId,
        input.mapping.status,
        JSON.stringify(input.mapping.reasonCodes),
        new Date().toISOString(),
      )
  }

  recordTargetEvidence(input: {
    batchId: string
    targetKind: string
    targetId: string
    fingerprint: string
    sourceDigest: string
    capturedAt: string
  }): void {
    this.transaction(() => {
      this.db
        .prepare('DELETE FROM [rollback_results] WHERE batch_id = ? AND target_kind = ? AND target_id = ?')
        .run(input.batchId, input.targetKind, input.targetId)
      this.db
        .prepare(
          `INSERT INTO [rollback_evidence]
            (batch_id, target_kind, target_id, fingerprint, source_digest, captured_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(batch_id, target_kind, target_id) DO UPDATE /* local sqlite upsert */ SET
             fingerprint=excluded.fingerprint,
             source_digest=excluded.source_digest,
             captured_at=excluded.captured_at`,
        )
        .run(
          input.batchId,
          input.targetKind,
          input.targetId,
          input.fingerprint,
          input.sourceDigest,
          input.capturedAt,
        )
    })
  }

  targetEvidence(batchId: string, targetKind: string, targetId: string): TargetEvidence | null {
    const row = this.db
      .prepare(
        `SELECT * FROM [rollback_evidence]
         WHERE batch_id = ? AND target_kind = ? AND target_id = ?`,
      )
      .get(batchId, targetKind, targetId) as Row | undefined
    return row === undefined ? null : evidenceOf(row)
  }

  listTargetEvidence(batchId: string): TargetEvidence[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM [rollback_evidence] WHERE batch_id = ?
           ORDER BY target_kind, target_id`,
        )
        .all(batchId) as Row[]
    ).map(evidenceOf)
  }

  recordRollbackResult(input: {
    batchId: string
    targetKind: string
    targetId: string
    status: RollbackResult['status']
    reasonCodes: readonly string[]
  }): void {
    this.db
      .prepare(
        `INSERT INTO [rollback_results]
          (batch_id, target_kind, target_id, status, reason_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(batch_id, target_kind, target_id) DO UPDATE /* local sqlite upsert */ SET
           status=excluded.status, reason_json=excluded.reason_json`,
      )
      .run(
        input.batchId,
        input.targetKind,
        input.targetId,
        input.status,
        JSON.stringify(input.reasonCodes),
        new Date().toISOString(),
      )
  }

  rollbackResult(batchId: string, targetKind: string, targetId: string): RollbackResult | null {
    const row = this.db
      .prepare(
        `SELECT * FROM [rollback_results]
         WHERE batch_id = ? AND target_kind = ? AND target_id = ?`,
      )
      .get(batchId, targetKind, targetId) as Row | undefined
    return row === undefined ? null : rollbackResultOf(row)
  }

  checkpoint(input: {
    batchId: string
    itemKey: string
    stage: string
    state: string
    detail: Readonly<Record<string, unknown>>
  }): void {
    this.db
      .prepare(
        `INSERT INTO [checkpoints] (batch_id, item_key, stage, state, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.batchId,
        input.itemKey,
        input.stage,
        input.state,
        JSON.stringify(input.detail),
        new Date().toISOString(),
      )
  }

  audit(input: {
    batchId: string
    event: string
    sourceKey: string | null
    detail: Readonly<Record<string, unknown>>
  }): void {
    this.db
      .prepare(
        `INSERT INTO [audit_events] (batch_id, event, source_key, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.batchId,
        input.event,
        input.sourceKey,
        JSON.stringify(input.detail),
        new Date().toISOString(),
      )
  }

  listItems(batchId: string): StoredItem[] {
    return (
      this.db.prepare('SELECT * FROM [items] WHERE batch_id = ? ORDER BY source_key').all(batchId) as Row[]
    ).map(itemOf)
  }

  listMappings(batchId: string): StoredMapping[] {
    return (
      this.db
        .prepare('SELECT * FROM [mappings] WHERE batch_id = ? ORDER BY source_key, target_kind, target_id')
        .all(batchId) as Row[]
    ).map(mappingOf)
  }

  listArtifacts(): ArtifactRecord[] {
    return (this.db.prepare('SELECT * FROM [artifacts] ORDER BY digest').all() as Row[]).map(artifactOf)
  }

  saveUnits(batchId: string, units: readonly MigrationUnitReport[]): void {
    this.db.prepare('DELETE FROM [units] WHERE batch_id = ?').run(batchId)
    const insert = this.db.prepare('INSERT INTO [units] (batch_id, unit_id, report_json) VALUES (?, ?, ?)')
    for (const unit of units) insert.run(batchId, unit.id, JSON.stringify(unit))
  }

  listUnits(batchId: string): MigrationUnitReport[] {
    const rows = this.db
      .prepare('SELECT report_json FROM [units] WHERE batch_id = ? ORDER BY unit_id')
      .all(batchId) as Row[]
    return rows.map((row) => JSON.parse(stringOf(row, 'report_json')) as MigrationUnitReport)
  }

  listBatches(): BatchRecord[] {
    return (this.db.prepare('SELECT * FROM [batches] ORDER BY created_at, id').all() as Row[]).map((row) => ({
      id: stringOf(row, 'id'),
      status: stringOf(row, 'status') as BatchStatus,
      sourceDigest: stringOf(row, 'source_digest'),
      workspaceId: stringOf(row, 'workspace_id'),
      ownerNamespace: stringOf(row, 'owner_namespace'),
      userId: stringOf(row, 'user_id'),
      scopeFingerprint: nullableString(row, 'scope_fingerprint'),
      createdAt: stringOf(row, 'created_at'),
      updatedAt: stringOf(row, 'updated_at'),
    }))
  }

  listAudit(
    batchId: string,
  ): { event: string; sourceKey: string | null; detail: unknown; createdAt: string }[] {
    const rows = this.db
      .prepare('SELECT * FROM [audit_events] WHERE batch_id = ? ORDER BY id')
      .all(batchId) as Row[]
    return rows.map((row) => ({
      event: stringOf(row, 'event'),
      sourceKey: nullableString(row, 'source_key'),
      detail: JSON.parse(stringOf(row, 'detail_json')) as unknown,
      createdAt: stringOf(row, 'created_at'),
    }))
  }
}
