import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  audit as auditEvent,
  checkpoint as checkpointEvent,
  claimLease as claimLeaseRecord,
  listAudit as listAuditEvents,
  listTargetEvidence as listTargetEvidenceRows,
  recordRollbackResult as recordRollbackResultRow,
  recordTargetEvidence as recordTargetEvidenceRow,
  releaseLease as releaseLeaseRecord,
  rollbackResult as rollbackResultRow,
  targetEvidence as targetEvidenceRow,
} from './ledger-evidence.ts'
import { initializeLedger, withTransaction } from './ledger-schema.ts'
import {
  createBatch as createBatchRow,
  getBatch as getBatchRow,
  listArtifacts as listArtifactRows,
  listBatches as listBatchRows,
  listItems as listItemRows,
  listMappings as listMappingRows,
  listUnits as listUnitRows,
  recordArtifacts as recordArtifactRows,
  recordMapping as recordMappingRow,
  replacePlan as replacePlanRows,
  saveUnits as saveUnitRows,
  setBatchStatus as setBatchStatusRow,
  updateItem as updateItemRow,
  updateItemArtifact as updateItemArtifactRow,
} from './ledger-state.ts'
import type {
  ArtifactRecord,
  BatchRecord,
  BatchStatus,
  MigrationDisposition,
  MigrationFileReport,
  MigrationMappingReport,
  MigrationUnitReport,
  RollbackResult,
  StoredItem,
  StoredMapping,
  TargetEvidence,
} from './types.ts'

export class MigrationLedger {
  private readonly db: DatabaseSync

  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(file)
    initializeLedger(this.db)
  }

  close(): void {
    this.db.close()
  }

  transaction<T>(action: () => T): T {
    return withTransaction(this.db, action)
  }

  createBatch(input: {
    id: string
    sourceDigest: string
    workspaceId: string
    ownerNamespace: string
    userId: string
    scopeFingerprint: string
  }): BatchRecord {
    return createBatchRow(this.db, input)
  }

  getBatch(id: string): BatchRecord | null {
    return getBatchRow(this.db, id)
  }

  setBatchStatus(id: string, status: BatchStatus): void {
    setBatchStatusRow(this.db, id, status)
  }

  replacePlan(input: {
    batchId: string
    files: readonly MigrationFileReport[]
    artifacts: readonly ArtifactRecord[]
  }): void {
    replacePlanRows(this.db, input)
  }

  recordArtifacts(artifacts: readonly ArtifactRecord[]): void {
    recordArtifactRows(this.db, artifacts)
  }

  claimLease(input: { batchId: string; itemKey: string; owner: string; ttlMs: number }): string | null {
    return claimLeaseRecord(this.db, input)
  }

  releaseLease(batchId: string, itemKey: string, token: string): void {
    releaseLeaseRecord(this.db, batchId, itemKey, token)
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
    updateItemRow(this.db, input)
  }

  updateItemArtifact(input: {
    batchId: string
    sourceKey: string
    artifactKind: MigrationFileReport['artifactKind']
  }): void {
    updateItemArtifactRow(this.db, input)
  }

  recordMapping(input: { batchId: string; mapping: MigrationMappingReport }): void {
    recordMappingRow(this.db, input)
  }

  recordTargetEvidence(input: {
    batchId: string
    targetKind: string
    targetId: string
    fingerprint: string
    sourceDigest: string
    capturedAt: string
  }): void {
    recordTargetEvidenceRow(this.db, input)
  }

  targetEvidence(batchId: string, targetKind: string, targetId: string): TargetEvidence | null {
    return targetEvidenceRow(this.db, batchId, targetKind, targetId)
  }

  listTargetEvidence(batchId: string): TargetEvidence[] {
    return listTargetEvidenceRows(this.db, batchId)
  }

  recordRollbackResult(input: {
    batchId: string
    targetKind: string
    targetId: string
    status: RollbackResult['status']
    reasonCodes: readonly string[]
  }): void {
    recordRollbackResultRow(this.db, input)
  }

  rollbackResult(batchId: string, targetKind: string, targetId: string): RollbackResult | null {
    return rollbackResultRow(this.db, batchId, targetKind, targetId)
  }

  checkpoint(input: {
    batchId: string
    itemKey: string
    stage: string
    state: string
    detail: Readonly<Record<string, unknown>>
  }): void {
    checkpointEvent(this.db, input)
  }

  audit(input: {
    batchId: string
    event: string
    sourceKey: string | null
    detail: Readonly<Record<string, unknown>>
  }): void {
    auditEvent(this.db, input)
  }

  listItems(batchId: string): StoredItem[] {
    return listItemRows(this.db, batchId)
  }

  listMappings(batchId: string): StoredMapping[] {
    return listMappingRows(this.db, batchId)
  }

  listArtifacts(): ArtifactRecord[] {
    return listArtifactRows(this.db)
  }

  saveUnits(batchId: string, units: readonly MigrationUnitReport[]): void {
    saveUnitRows(this.db, batchId, units)
  }

  listUnits(batchId: string): MigrationUnitReport[] {
    return listUnitRows(this.db, batchId)
  }

  listBatches(): BatchRecord[] {
    return listBatchRows(this.db)
  }

  listAudit(
    batchId: string,
  ): { event: string; sourceKey: string | null; detail: unknown; createdAt: string }[] {
    return listAuditEvents(this.db, batchId)
  }
}
