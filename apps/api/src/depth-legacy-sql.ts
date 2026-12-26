import { adminSqlExecute, adminSqlSelect } from '@optisensus/database'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.js'

export const MAX_LEGACY_VIDEO_BYTES = 64 * 1024 * 1024
export const OUTBOX_LEASE_MS = 60_000

const TOTAL_SQL = 'SELECT count(*)::int AS "count" FROM "business"."depth_artifacts"'
const HAS_DATA_SQL = 'SELECT "id" FROM "business"."depth_artifacts" WHERE "data" IS NOT NULL LIMIT 1'
const PENDING_SQL =
  'SELECT "id", "job_id" AS "jobId", "workspace_id" AS "workspaceId", "owner_namespace" AS "ownerNamespace", "project_id" AS "projectId", "kind", "content_type" AS "contentType", "bytes", "sha256", "frame_count" AS "frameCount", "frame_interval_ms" AS "frameIntervalMs", "width", "height", "platform_version_id" AS "platformVersionId", "holder_id" AS "holderId", "time_base_numerator" AS "timeBaseNumerator", "time_base_denominator" AS "timeBaseDenominator" FROM "business"."depth_artifacts" WHERE "platform_version_id" IS NULL OR "holder_id" IS NULL OR "time_base_numerator" IS NULL OR "time_base_denominator" IS NULL ORDER BY "id"'
export const PENDING_DATA_SQL =
  'SELECT "id", "job_id" AS "jobId", "workspace_id" AS "workspaceId", "owner_namespace" AS "ownerNamespace", "project_id" AS "projectId", "kind", "content_type" AS "contentType", "bytes", "sha256", "frame_count" AS "frameCount", "frame_interval_ms" AS "frameIntervalMs", "width", "height", "platform_version_id" AS "platformVersionId", "holder_id" AS "holderId", "time_base_numerator" AS "timeBaseNumerator", "time_base_denominator" AS "timeBaseDenominator", "data" FROM "business"."depth_artifacts" WHERE "platform_version_id" IS NULL OR "holder_id" IS NULL OR "time_base_numerator" IS NULL OR "time_base_denominator" IS NULL ORDER BY "id"'
const LEGACY_BYTES_SQL =
  'SELECT COALESCE(SUM(octet_length("data")), 0)::bigint AS "bytes" FROM "business"."depth_artifacts"'
export const ARTIFACT_META_SQL =
  'SELECT "platform_version_id" AS "platformVersionId", "holder_id" AS "holderId", "time_base_numerator" AS "timeBaseNumerator", "time_base_denominator" AS "timeBaseDenominator" FROM "business"."depth_artifacts" WHERE "id" = $1'
export const UPDATE_ARTIFACT_SQL =
  'UPDATE "business"."depth_artifacts" SET "platform_version_id" = $1, "holder_id" = $2, "time_base_numerator" = $3, "time_base_denominator" = $4 WHERE "id" = $5 AND "platform_version_id" IS NULL AND "holder_id" IS NULL AND "time_base_numerator" IS NULL AND "time_base_denominator" IS NULL'
export const COMPLETE_OUTBOX_LEASE_SQL =
  'UPDATE "business"."depth_hold_outbox" SET "status" = \'done\', "completed_at" = $3::timestamptz AT TIME ZONE \'UTC\', "updated_at" = $3::timestamptz AT TIME ZONE \'UTC\', "lease_owner" = NULL, "lease_expires_at" = NULL WHERE "id" = $1 AND "status" = \'pending\' AND "lease_owner" = $2'
export const INSERT_OUTBOX_SQL =
  'INSERT INTO "business"."depth_hold_outbox" ("id", "workspace_id", "owner_namespace", "workbench", "platform_version_id", "holder_id", "operation", "status", "attempts", "lease_owner", "lease_expires_at", "created_at", "updated_at", "completed_at") VALUES ($1, $2, $3, \'ic\', $4, $5, \'release\', \'pending\', 0, $6, $7::timestamptz AT TIME ZONE \'UTC\', $8::timestamptz AT TIME ZONE \'UTC\', $8::timestamptz AT TIME ZONE \'UTC\', NULL)'
const MARK_DONE_SQL =
  'UPDATE "business"."depth_hold_outbox" SET "status" = \'done\', "completed_at" = $2::timestamptz AT TIME ZONE \'UTC\', "updated_at" = $2::timestamptz AT TIME ZONE \'UTC\', "lease_owner" = NULL, "lease_expires_at" = NULL WHERE "id" = $1 AND "status" = \'pending\''
const MARK_ATTEMPT_SQL =
  'UPDATE "business"."depth_hold_outbox" SET "attempts" = "attempts" + 1, "updated_at" = $2::timestamptz AT TIME ZONE \'UTC\', "lease_owner" = NULL, "lease_expires_at" = NULL WHERE "id" = $1 AND "status" = \'pending\''

type CountRow = { count: number }
type BytesRow = { bytes: string | number }
export type PendingRow = {
  id: string
  jobId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  kind: string
  contentType: string
  bytes: number
  sha256: string
  frameCount: number
  frameIntervalMs: number
  width: number
  height: number
  platformVersionId: string | null
  holderId: string | null
  timeBaseNumerator: number | null
  timeBaseDenominator: number | null
  data?: Buffer | null
}
export type ArtifactMetaRow = {
  platformVersionId: string | null
  holderId: string | null
  timeBaseNumerator: number | null
  timeBaseDenominator: number | null
}

export type DepthLegacyCheck = {
  readonly total: number
  readonly metadataColumnsReady: boolean
  readonly hasLegacyData: boolean
  readonly pending: number
  readonly legacyBytes: number
  readonly readyForDrop: boolean
}

async function markOutboxDone(databaseUrl: string, outboxId: string, nowIso: string): Promise<void> {
  await adminSqlExecute(databaseUrl, MARK_DONE_SQL, [outboxId, nowIso])
}

export async function releaseOutboxHold(
  databaseUrl: string,
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  hold: { outboxId: string; platformVersionId: string; holderId: string },
  nowIso: string,
): Promise<boolean> {
  try {
    await platform.releaseHold(caller, hold.platformVersionId, hold.holderId)
    await markOutboxDone(databaseUrl, hold.outboxId, nowIso)
    return true
  } catch {
    await adminSqlExecute(databaseUrl, MARK_ATTEMPT_SQL, [hold.outboxId, nowIso]).catch(() => undefined)
    return false
  }
}

function missingColumn(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '42703'
  )
}

async function optionalSelect<T extends Record<string, unknown>>(
  databaseUrl: string,
  statement: string,
  params: readonly unknown[] = [],
): Promise<T[] | null> {
  try {
    return await adminSqlSelect<T>(databaseUrl, statement, params)
  } catch (error) {
    if (missingColumn(error)) return null
    throw error
  }
}

export async function checkDepthLegacy(databaseUrl: string): Promise<DepthLegacyCheck> {
  const totalRows = await adminSqlSelect<CountRow>(databaseUrl, TOTAL_SQL)
  const total = totalRows[0]?.count ?? 0
  const dataRows = await optionalSelect(databaseUrl, HAS_DATA_SQL)
  const hasLegacyData = dataRows !== null && dataRows.length > 0
  const pendingMeta = await optionalSelect<Record<string, unknown>>(databaseUrl, PENDING_SQL)
  const metadataColumnsReady = pendingMeta !== null
  const pending = metadataColumnsReady ? (pendingMeta as unknown[]).length : total
  const bytesRows = hasLegacyData ? await adminSqlSelect<BytesRow>(databaseUrl, LEGACY_BYTES_SQL) : []
  const legacyBytes = Number(bytesRows[0]?.bytes ?? 0)
  return {
    total,
    metadataColumnsReady,
    hasLegacyData,
    pending,
    legacyBytes,
    readyForDrop: metadataColumnsReady && pending === 0,
  }
}
