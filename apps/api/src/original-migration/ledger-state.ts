import type { DatabaseSync } from 'node:sqlite'
import {
  artifactOf,
  batchOf,
  itemOf,
  mappingOf,
  stringOf,
  withTransaction,
  type Row,
} from './ledger-schema.ts'
import type {
  ArtifactRecord,
  BatchRecord,
  BatchStatus,
  MigrationDisposition,
  MigrationFileReport,
  MigrationMappingReport,
  MigrationUnitReport,
  StoredItem,
  StoredMapping,
} from './types.ts'

export function createBatch(
  db: DatabaseSync,
  input: {
    id: string
    sourceDigest: string
    workspaceId: string
    ownerNamespace: string
    userId: string
    scopeFingerprint: string
  },
): BatchRecord {
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO [batches]
      (id, status, source_digest, workspace_id, owner_namespace, user_id, scope_fingerprint,
       created_at, updated_at)
     VALUES (?, 'planned', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.sourceDigest,
    input.workspaceId,
    input.ownerNamespace,
    input.userId,
    input.scopeFingerprint,
    now,
    now,
  )
  return getBatch(db, input.id)!
}

export function getBatch(db: DatabaseSync, id: string): BatchRecord | null {
  const row = db.prepare('SELECT * FROM [batches] WHERE id = ?').get(id) as Row | undefined
  return row === undefined ? null : batchOf(row)
}

export function setBatchStatus(db: DatabaseSync, id: string, status: BatchStatus): void {
  db.prepare('UPDATE [batches] SET status = ?, updated_at = ? WHERE id = ?').run(
    status,
    new Date().toISOString(),
    id,
  )
}

function insertPlanArtifacts(db: DatabaseSync, artifacts: readonly ArtifactRecord[]): void {
  const insert = db.prepare(
    `INSERT INTO [artifacts] (digest, bytes, storage_kind, credential_bearing)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(digest) DO UPDATE /* local sqlite upsert */ SET bytes=excluded.bytes,
       storage_kind=excluded.storage_kind, credential_bearing=excluded.credential_bearing`,
  )
  for (const artifact of artifacts) {
    insert.run(artifact.digest, artifact.bytes, artifact.storageKind, artifact.credentialBearing ? 1 : 0)
  }
}

function insertPlanItems(db: DatabaseSync, batchId: string, files: readonly MigrationFileReport[]): void {
  const insert = db.prepare(
    `INSERT INTO [items]
      (batch_id, source_key, kind, digest, bytes, extension, disposition, reason_json, artifact_kind,
       target_kind, target_id, error_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`,
  )
  for (const file of files) {
    insert.run(
      batchId,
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
}

export function replacePlan(
  db: DatabaseSync,
  input: {
    batchId: string
    files: readonly MigrationFileReport[]
    artifacts: readonly ArtifactRecord[]
  },
): void {
  withTransaction(db, () => {
    db.prepare('DELETE FROM [items] WHERE batch_id = ?').run(input.batchId)
    db.prepare('DELETE FROM [mappings] WHERE batch_id = ?').run(input.batchId)
    insertPlanArtifacts(db, input.artifacts)
    insertPlanItems(db, input.batchId, input.files)
  })
}

export function recordArtifacts(db: DatabaseSync, artifacts: readonly ArtifactRecord[]): void {
  const insert = db.prepare(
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
    insert.run(artifact.digest, artifact.bytes, artifact.storageKind, artifact.credentialBearing ? 1 : 0)
  }
}

export function updateItem(
  db: DatabaseSync,
  input: {
    batchId: string
    sourceKey: string
    disposition: MigrationDisposition
    reasonCodes: readonly string[]
    targetKind?: string
    targetId?: string
    errorCode?: string
  },
): void {
  db.prepare(
    `UPDATE [items] SET disposition = ?, reason_json = ?, target_kind = COALESCE(?, target_kind),
       target_id = COALESCE(?, target_id), error_code = ?
     WHERE batch_id = ? AND source_key = ?`,
  ).run(
    input.disposition,
    JSON.stringify(input.reasonCodes),
    input.targetKind ?? null,
    input.targetId ?? null,
    input.errorCode ?? null,
    input.batchId,
    input.sourceKey,
  )
}

export function updateItemArtifact(
  db: DatabaseSync,
  input: {
    batchId: string
    sourceKey: string
    artifactKind: MigrationFileReport['artifactKind']
  },
): void {
  db.prepare('UPDATE [items] SET artifact_kind = ? WHERE batch_id = ? AND source_key = ?').run(
    input.artifactKind,
    input.batchId,
    input.sourceKey,
  )
}

export function recordMapping(
  db: DatabaseSync,
  input: { batchId: string; mapping: MigrationMappingReport },
): void {
  db.prepare(
    `INSERT INTO [mappings]
      (batch_id, source_key, source_kind, source_digest, target_kind, target_id, status, reason_json,
       created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(batch_id, source_key, target_kind, target_id) DO UPDATE /* local sqlite upsert */ SET
       status=CASE WHEN [mappings].status = 'created' THEN 'created' ELSE excluded.status END,
       reason_json=excluded.reason_json`,
  ).run(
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

export function listItems(db: DatabaseSync, batchId: string): StoredItem[] {
  return (
    db.prepare('SELECT * FROM [items] WHERE batch_id = ? ORDER BY source_key').all(batchId) as Row[]
  ).map(itemOf)
}

export function listMappings(db: DatabaseSync, batchId: string): StoredMapping[] {
  return (
    db
      .prepare('SELECT * FROM [mappings] WHERE batch_id = ? ORDER BY source_key, target_kind, target_id')
      .all(batchId) as Row[]
  ).map(mappingOf)
}

export function listArtifacts(db: DatabaseSync): ArtifactRecord[] {
  return (db.prepare('SELECT * FROM [artifacts] ORDER BY digest').all() as Row[]).map(artifactOf)
}

export function saveUnits(db: DatabaseSync, batchId: string, units: readonly MigrationUnitReport[]): void {
  db.prepare('DELETE FROM [units] WHERE batch_id = ?').run(batchId)
  const insert = db.prepare('INSERT INTO [units] (batch_id, unit_id, report_json) VALUES (?, ?, ?)')
  for (const unit of units) insert.run(batchId, unit.id, JSON.stringify(unit))
}

export function listUnits(db: DatabaseSync, batchId: string): MigrationUnitReport[] {
  const rows = db
    .prepare('SELECT report_json FROM [units] WHERE batch_id = ? ORDER BY unit_id')
    .all(batchId) as Row[]
  return rows.map((row) => JSON.parse(stringOf(row, 'report_json')) as MigrationUnitReport)
}

export function listBatches(db: DatabaseSync): BatchRecord[] {
  return (db.prepare('SELECT * FROM [batches] ORDER BY created_at, id').all() as Row[]).map(batchOf)
}
