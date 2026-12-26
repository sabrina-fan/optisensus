import { randomUUID } from 'node:crypto'
import { adminSqlExecute, adminSqlSelect, adminSqlTransaction, type SqlExecutor } from '@optisensus/database'
import {
  checkDepthLegacy,
  COMPLETE_OUTBOX_LEASE_SQL,
  ARTIFACT_META_SQL,
  INSERT_OUTBOX_SQL,
  MAX_LEGACY_VIDEO_BYTES,
  OUTBOX_LEASE_MS,
  PENDING_DATA_SQL,
  releaseOutboxHold,
  UPDATE_ARTIFACT_SQL,
  type ArtifactMetaRow,
  type DepthLegacyCheck,
  type PendingRow,
} from './depth-legacy-sql.js'
import { timeBaseOf } from './depth/video.js'
import { putUploadPart, uploadMediaVersion, type UploadPartFn } from './imports-upload.js'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.js'

export type DepthLegacyExportRow = {
  readonly id: string
  readonly platformVersionId?: string
  readonly holderId?: string
}

export type DepthLegacyExportReport = {
  readonly total: number
  readonly exported: number
  readonly skipped: number
  readonly failed: number
  readonly pending: number
  readonly exportedRows: readonly DepthLegacyExportRow[]
  readonly errors: readonly string[]
}

export type ExportDepthLegacyInput = {
  readonly databaseUrl: string
  readonly platform: PlatformAssetsClient
  readonly now?: () => Date
  readonly uploadPart?: UploadPartFn
  readonly randomId?: () => string
  readonly callerActorId?: string
}

export { checkDepthLegacy }

const LEGACY_ROW_CHECKS: readonly ((row: PendingRow) => string | undefined)[] = [
  (row) => (row.kind === 'depth_video' ? undefined : 'DEPTH_LEGACY_KIND_INVALID'),
  (row) => (row.contentType === 'video/x-msvideo' ? undefined : 'DEPTH_LEGACY_CONTENT_TYPE_INVALID'),
  (row) =>
    Number.isSafeInteger(row.bytes) && row.bytes > 0 && row.bytes <= MAX_LEGACY_VIDEO_BYTES
      ? undefined
      : 'DEPTH_LEGACY_BYTES_INVALID',
  (row) =>
    Buffer.isBuffer(row.data) && row.data.length === row.bytes ? undefined : 'DEPTH_LEGACY_DATA_MISMATCH',
  (row) =>
    Number.isSafeInteger(row.frameCount) && row.frameCount > 0
      ? undefined
      : 'DEPTH_LEGACY_FRAME_COUNT_INVALID',
  (row) =>
    Number.isSafeInteger(row.frameIntervalMs) && row.frameIntervalMs > 0 && row.frameIntervalMs <= 1000
      ? undefined
      : 'DEPTH_LEGACY_FRAME_INTERVAL_INVALID',
  (row) => (Number.isSafeInteger(row.width) && row.width > 0 ? undefined : 'DEPTH_LEGACY_WIDTH_INVALID'),
  (row) => (Number.isSafeInteger(row.height) && row.height > 0 ? undefined : 'DEPTH_LEGACY_HEIGHT_INVALID'),
  (row) => (/^[0-9a-f]{64}$/u.test(row.sha256) ? undefined : 'DEPTH_LEGACY_SHA256_INVALID'),
]

function validateLegacyRow(row: PendingRow): string | undefined {
  for (const check of LEGACY_ROW_CHECKS) {
    const error = check(row)
    if (error !== undefined) return error
  }
  return undefined
}

type BackfillMetadataParams = {
  readonly databaseUrl: string
  readonly rowId: string
  readonly platformVersionId: string
  readonly holderId: string
  readonly timeBase: { scale: number; rate: number }
  readonly outboxId: string
  readonly leaseOwner: string
  readonly now: Date
}

function nonempty(value: string | null): boolean {
  return value !== null && value.length > 0
}

function positive(value: number | null): boolean {
  return value !== null && value >= 1
}

function validArtifactMeta(meta: ArtifactMetaRow | undefined): boolean {
  return (
    meta !== undefined &&
    nonempty(meta.platformVersionId) &&
    nonempty(meta.holderId) &&
    positive(meta.timeBaseNumerator) &&
    positive(meta.timeBaseDenominator)
  )
}

async function backfillTransaction(
  execute: SqlExecutor,
  params: BackfillMetadataParams,
): Promise<'backfilled' | 'already_backfilled' | 'metadata_missing'> {
  const updated = await execute(UPDATE_ARTIFACT_SQL, [
    params.platformVersionId,
    params.holderId,
    params.timeBase.scale,
    params.timeBase.rate,
    params.rowId,
  ])
  if (updated.rowCount !== 1) {
    const metaRows = await execute<ArtifactMetaRow>(ARTIFACT_META_SQL, [params.rowId])
    return validArtifactMeta(metaRows.rows[0]) ? 'already_backfilled' : 'metadata_missing'
  }
  const outbox = await execute(COMPLETE_OUTBOX_LEASE_SQL, [
    params.outboxId,
    params.leaseOwner,
    params.now.toISOString(),
  ])
  if (outbox.rowCount !== 1) throw new Error('DEPTH_LEGACY_OUTBOX_LEASE_LOST')
  return 'backfilled'
}

function backfillMetadata(
  params: BackfillMetadataParams,
): Promise<'backfilled' | 'already_backfilled' | 'metadata_missing'> {
  return adminSqlTransaction(params.databaseUrl, (execute) => backfillTransaction(execute, params))
}

type ResolvedExportInput = Required<
  Pick<
    ExportDepthLegacyInput,
    'databaseUrl' | 'platform' | 'now' | 'uploadPart' | 'randomId' | 'callerActorId'
  >
>

type RowOutcome = {
  readonly outcome: 'exported' | 'skipped' | 'failed'
  readonly platformVersionId?: string
  readonly holderId?: string
  readonly error?: string
}

type ExportIdentity = {
  readonly outboxId: string
  readonly holderId: string
  readonly leaseOwner: string
  readonly caller: PlatformCaller
  readonly nowDate: Date
  readonly nowIso: string
  readonly leaseExpiresIso: string
}

function exportIdentity(input: ResolvedExportInput, row: PendingRow): ExportIdentity {
  const token = input.randomId()
  const caller: PlatformCaller = {
    ownerNamespace: row.ownerNamespace,
    actorId: input.callerActorId,
  }
  const nowDate = input.now()
  return {
    outboxId: `depth-legacy-outbox:${token}`,
    holderId: `depth-legacy-holder:${row.id}:${token}`,
    leaseOwner: `legacy:${token}`,
    caller,
    nowDate,
    nowIso: nowDate.toISOString(),
    leaseExpiresIso: new Date(nowDate.getTime() + OUTBOX_LEASE_MS).toISOString(),
  }
}

async function uploadRow(
  input: ResolvedExportInput,
  row: PendingRow,
  data: Buffer,
  caller: PlatformCaller,
): Promise<string> {
  const uploaded = await uploadMediaVersion(
    input.platform,
    caller,
    {
      name: `depth-${row.jobId}.avi`,
      mimeType: row.contentType,
      bytes: row.bytes,
      sha256: row.sha256,
      data,
    },
    input.uploadPart,
    { retentionClass: 'result' },
  )
  return uploaded.platformVersionId
}

async function insertOutbox(
  input: ResolvedExportInput,
  row: PendingRow,
  identity: ExportIdentity,
  platformVersionId: string,
): Promise<void> {
  await adminSqlExecute(input.databaseUrl, INSERT_OUTBOX_SQL, [
    identity.outboxId,
    row.workspaceId,
    row.ownerNamespace,
    platformVersionId,
    identity.holderId,
    identity.leaseOwner,
    identity.leaseExpiresIso,
    identity.nowIso,
  ])
}

function failedRow(rowId: string, error: unknown): RowOutcome {
  return { outcome: 'failed', error: `${rowId}: ${errorMessage(error)}` }
}

async function finalizeRow(
  input: ResolvedExportInput,
  row: PendingRow,
  identity: ExportIdentity,
  platformVersionId: string,
): Promise<RowOutcome> {
  const hold = { outboxId: identity.outboxId, platformVersionId, holderId: identity.holderId }
  let result: 'backfilled' | 'already_backfilled' | 'metadata_missing'
  try {
    result = await backfillMetadata({
      databaseUrl: input.databaseUrl,
      rowId: row.id,
      platformVersionId,
      holderId: identity.holderId,
      timeBase: timeBaseOf(row.frameIntervalMs),
      outboxId: identity.outboxId,
      leaseOwner: identity.leaseOwner,
      now: identity.nowDate,
    })
  } catch (error) {
    await releaseOutboxHold(input.databaseUrl, input.platform, identity.caller, hold, identity.nowIso)
    return failedRow(row.id, error)
  }
  if (result === 'backfilled') {
    return { outcome: 'exported', platformVersionId, holderId: identity.holderId }
  }
  await releaseOutboxHold(input.databaseUrl, input.platform, identity.caller, hold, identity.nowIso)
  if (result === 'already_backfilled') return { outcome: 'skipped' }
  return { outcome: 'failed', error: `${row.id}: DEPTH_LEGACY_METADATA_BACKFILL_MISSED` }
}

async function exportRow(input: ResolvedExportInput, row: PendingRow): Promise<RowOutcome> {
  const validation = validateLegacyRow(row)
  if (validation !== undefined) return { outcome: 'failed', error: `${row.id}: ${validation}` }
  const data = row.data
  if (!Buffer.isBuffer(data)) return { outcome: 'failed', error: `${row.id}: DEPTH_LEGACY_DATA_MISMATCH` }
  const identity = exportIdentity(input, row)
  let platformVersionId: string
  try {
    platformVersionId = await uploadRow(input, row, data, identity.caller)
  } catch (error) {
    return failedRow(row.id, error)
  }
  try {
    await insertOutbox(input, row, identity, platformVersionId)
  } catch (error) {
    return failedRow(row.id, error)
  }
  try {
    await input.platform.acquireHold(identity.caller, platformVersionId, identity.holderId)
  } catch (error) {
    const hold = { outboxId: identity.outboxId, platformVersionId, holderId: identity.holderId }
    await releaseOutboxHold(input.databaseUrl, input.platform, identity.caller, hold, identity.nowIso)
    return failedRow(row.id, error)
  }
  return finalizeRow(input, row, identity, platformVersionId)
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function resolveExportInput(input: ExportDepthLegacyInput): ResolvedExportInput {
  return {
    databaseUrl: input.databaseUrl,
    platform: input.platform,
    now: input.now ?? (() => new Date()),
    uploadPart: input.uploadPart ?? putUploadPart,
    randomId: input.randomId ?? randomUUID,
    callerActorId: input.callerActorId ?? 'depth-legacy-export',
  }
}

function emptyLegacyReport(check: DepthLegacyCheck): DepthLegacyExportReport {
  return {
    total: check.total,
    exported: 0,
    skipped: 0,
    failed: 0,
    pending: 0,
    exportedRows: [],
    errors: [],
  }
}

type ExportRun = {
  exported: number
  skipped: number
  failed: number
  exportedRows: DepthLegacyExportRow[]
  errors: string[]
}

async function runExports(input: ResolvedExportInput, rows: readonly PendingRow[]): Promise<ExportRun> {
  const run: ExportRun = { exported: 0, skipped: 0, failed: 0, exportedRows: [], errors: [] }
  for (const row of rows) {
    const result = await exportRow(input, row)
    if (result.outcome === 'exported') {
      run.exported += 1
      run.exportedRows.push({
        id: row.id,
        ...(result.platformVersionId === undefined ? {} : { platformVersionId: result.platformVersionId }),
        ...(result.holderId === undefined ? {} : { holderId: result.holderId }),
      })
    } else if (result.outcome === 'skipped') {
      run.skipped += 1
    } else {
      run.failed += 1
      run.errors.push(result.error ?? `${row.id}: DEPTH_LEGACY_EXPORT_FAILED`)
    }
  }
  return run
}

export async function exportDepthLegacy(input: ExportDepthLegacyInput): Promise<DepthLegacyExportReport> {
  const check = await checkDepthLegacy(input.databaseUrl)
  if (!check.metadataColumnsReady) {
    throw new Error('DEPTH_ARTIFACT_PHASE1_REQUIRED: 请先应用第一阶段平台元数据迁移')
  }
  if (!check.hasLegacyData) {
    if (check.pending > 0) {
      throw new Error('DEPTH_ARTIFACT_LEGACY_DATA_MISSING: 存在待迁出行但未找到二进制列')
    }
    return emptyLegacyReport(check)
  }
  const rows = await adminSqlSelect<PendingRow>(input.databaseUrl, PENDING_DATA_SQL)
  const run = await runExports(resolveExportInput(input), rows)
  const after = await checkDepthLegacy(input.databaseUrl)
  return {
    total: check.total,
    exported: run.exported,
    skipped: run.skipped,
    failed: run.failed,
    pending: after.pending,
    exportedRows: run.exportedRows,
    errors: run.errors,
  }
}
