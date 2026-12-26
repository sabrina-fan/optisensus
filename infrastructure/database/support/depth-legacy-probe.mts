import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { adminSqlExecute, adminSqlSelect } from '../src/admin-sql.mts'

export type DepthArtifactColumn = {
  readonly column_name: string
  readonly is_nullable: string
}

export type LegacyDepthArtifact = {
  readonly id: string
  readonly platformVersionId: string | null
  readonly holderId: string | null
  readonly timeBaseNumerator: number | null
  readonly timeBaseDenominator: number | null
  readonly dataLength: number | null
}

export type LegacyDepthOutbox = {
  readonly id: string
  readonly platformVersionId: string
  readonly holderId: string
  readonly status: string
  readonly attempts: number
  readonly completedAt: Date | null
  readonly leaseOwner: string | null
}

export type LegacyDepthRowInput = {
  readonly id: string
  readonly jobId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly bytes: Buffer
  readonly sha256: string
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly width: number
  readonly height: number
}

function phase2MigrationSql(): string {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../prisma/business/migrations/20261231120000_depth_artifacts_drop_data/migration.sql',
        import.meta.url,
      ),
    ),
    'utf8',
  )
}

export async function applyDepthPhase2Migration(databaseUrl: string): Promise<void> {
  await adminSqlExecute(databaseUrl, phase2MigrationSql())
}

export async function simulateLegacyDepthSchema(databaseUrl: string): Promise<void> {
  await adminSqlExecute(
    databaseUrl,
    `ALTER TABLE business.depth_artifacts
       ADD COLUMN data BYTEA,
       ALTER COLUMN platform_version_id DROP NOT NULL,
       ALTER COLUMN holder_id DROP NOT NULL,
       ALTER COLUMN time_base_numerator DROP NOT NULL,
       ALTER COLUMN time_base_denominator DROP NOT NULL`,
  )
}

export async function insertLegacyDepthArtifact(
  databaseUrl: string,
  row: LegacyDepthRowInput,
): Promise<void> {
  await adminSqlExecute(
    databaseUrl,
    `INSERT INTO business.depth_artifacts
       (id, job_id, workspace_id, owner_namespace, project_id, kind, content_type,
        bytes, sha256, frame_count, frame_interval_ms, width, height, created_at, data)
     VALUES ($1, $2, $3, $4, $5, 'depth_video', 'video/x-msvideo',
             $6, $7, $8, $9, $10, $11, NOW(), $12)`,
    [
      row.id,
      row.jobId,
      row.workspaceId,
      row.ownerNamespace,
      row.projectId,
      row.bytes.length,
      row.sha256,
      row.frameCount,
      row.frameIntervalMs,
      row.width,
      row.height,
      row.bytes,
    ],
  )
}

export async function depthArtifactColumns(databaseUrl: string): Promise<DepthArtifactColumn[]> {
  return adminSqlSelect<DepthArtifactColumn>(
    databaseUrl,
    `SELECT column_name, is_nullable
       FROM information_schema.columns
      WHERE table_schema = 'business' AND table_name = 'depth_artifacts'
      ORDER BY column_name`,
  )
}

export async function legacyDepthArtifact(
  databaseUrl: string,
  id: string,
): Promise<LegacyDepthArtifact | undefined> {
  const rows = await adminSqlSelect<LegacyDepthArtifact>(
    databaseUrl,
    `SELECT id,
            platform_version_id AS "platformVersionId",
            holder_id AS "holderId",
            time_base_numerator AS "timeBaseNumerator",
            time_base_denominator AS "timeBaseDenominator",
            CASE WHEN data IS NULL THEN NULL ELSE octet_length(data) END AS "dataLength"
       FROM business.depth_artifacts WHERE id = $1`,
    [id],
  )
  return rows[0]
}

export async function depthArtifactMetadataAfterDrop(
  databaseUrl: string,
  id: string,
): Promise<
  {
    platformVersionId: string
    holderId: string
    timeBaseNumerator: number
    timeBaseDenominator: number
  }[]
> {
  return adminSqlSelect(
    databaseUrl,
    `SELECT platform_version_id AS "platformVersionId",
            holder_id AS "holderId",
            time_base_numerator AS "timeBaseNumerator",
            time_base_denominator AS "timeBaseDenominator"
       FROM business.depth_artifacts WHERE id = $1`,
    [id],
  )
}

export async function legacyDepthOutbox(
  databaseUrl: string,
  workspaceId: string,
): Promise<LegacyDepthOutbox[]> {
  return adminSqlSelect<LegacyDepthOutbox>(
    databaseUrl,
    `SELECT id,
            platform_version_id AS "platformVersionId",
            holder_id AS "holderId",
            status,
            attempts,
            completed_at AS "completedAt",
            lease_owner AS "leaseOwner"
       FROM business.depth_hold_outbox
      WHERE workspace_id = $1
      ORDER BY created_at, id`,
    [workspaceId],
  )
}
