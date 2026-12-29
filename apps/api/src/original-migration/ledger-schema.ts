import type { DatabaseSync } from 'node:sqlite'
import { sqliteMainTables } from './local-sqlite.ts'
import type {
  ArtifactRecord,
  BatchRecord,
  BatchStatus,
  MigrationDisposition,
  MigrationMappingReport,
  MigrationSourceKind,
  MigrationTargetStatus,
  RollbackResult,
  StoredItem,
  StoredMapping,
  TargetEvidence,
} from './types.ts'

export type Row = Record<string, unknown>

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

export function initializeLedger(db: DatabaseSync): void {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const existing = sqliteMainTables(db)
  for (const [name, sql] of SCHEMA) if (!existing.has(name)) db.exec(sql)
  const batchColumns = db.prepare('PRAGMA table_info([batches])').all() as Row[]
  if (!batchColumns.some((row) => row.name === 'scope_fingerprint')) {
    db.exec('ALTER TABLE [batches] ADD COLUMN [scope_fingerprint] TEXT')
  }
}

export function withTransaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = action()
    db.exec('COMMIT')
    return value
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function stringOf(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`ledger field ${key} is invalid`)
  return value
}

export function nullableString(row: Row, key: string): string | null {
  const value = row[key]
  return typeof value === 'string' ? value : null
}

export function numberOf(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'number') return value
  throw new Error(`ledger field ${key} is invalid`)
}

export function stringsOf(json: string): string[] {
  const parsed = JSON.parse(json) as unknown
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
}

export function batchOf(row: Row): BatchRecord {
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

export function itemOf(row: Row): StoredItem {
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

export function mappingOf(row: Row): StoredMapping {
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

export function artifactOf(row: Row): ArtifactRecord {
  return {
    digest: stringOf(row, 'digest'),
    bytes: numberOf(row, 'bytes'),
    storageKind: stringOf(row, 'storage_kind') as ArtifactRecord['storageKind'],
    credentialBearing: numberOf(row, 'credential_bearing') === 1,
  }
}

export function evidenceOf(row: Row): TargetEvidence {
  return {
    batchId: stringOf(row, 'batch_id'),
    targetKind: stringOf(row, 'target_kind'),
    targetId: stringOf(row, 'target_id'),
    fingerprint: stringOf(row, 'fingerprint'),
    sourceDigest: stringOf(row, 'source_digest'),
    capturedAt: stringOf(row, 'captured_at'),
  }
}

export function rollbackResultOf(row: Row): RollbackResult {
  return {
    batchId: stringOf(row, 'batch_id'),
    targetKind: stringOf(row, 'target_kind'),
    targetId: stringOf(row, 'target_id'),
    status: stringOf(row, 'status') as RollbackResult['status'],
    reasonCodes: stringsOf(stringOf(row, 'reason_json')),
    createdAt: stringOf(row, 'created_at'),
  }
}

export type MappingRecord = MigrationMappingReport
