import { randomUUID } from 'node:crypto'
import type { RuntimeDb } from './qa-load-runtime-db.mts'

type CleanupRow = {
  id: string
  client_id: string
  environment: string | null
  tenant_id: string
  owner_namespace: string
  status: string
  file_name: string
}

export type RuntimeStorageCleanupFixture = {
  versions: Array<CleanupRow & { object_key: string; sha256: string }>
  uploads: Array<
    CleanupRow & {
      parts: string
      promoted_object_key: string | null
      promoted_sha256: string | null
    }
  >
}

export type RuntimeStorageCleanupResiduals = {
  residualDisposals: number
  remainingLive: number
}

function partObjectKeys(parts: string): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(parts) as unknown
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return []
    const objectKey = (item as Record<string, unknown>).objectKey
    return typeof objectKey === 'string' && objectKey.length > 0 ? [objectKey] : []
  })
}

export async function storageCleanupFixture(
  db: RuntimeDb,
  namespaces: readonly string[],
  fileNames: readonly string[],
): Promise<RuntimeStorageCleanupFixture> {
  const versions = await db.query<RuntimeStorageCleanupFixture['versions'][number]>(
    `SELECT id, client_id, environment, tenant_id, owner_namespace, object_key, sha256, status, file_name
       FROM platform.asset_versions
      WHERE owner_namespace = ANY($1::text[]) AND file_name = ANY($2::text[])
      ORDER BY id`,
    [namespaces, fileNames],
  )
  const uploads = await db.query<RuntimeStorageCleanupFixture['uploads'][number]>(
    `SELECT id, client_id, environment, tenant_id, owner_namespace, file_name, status, parts, promoted_object_key, promoted_sha256
       FROM platform.asset_uploads
      WHERE owner_namespace = ANY($1::text[]) AND file_name = ANY($2::text[])
      ORDER BY id`,
    [namespaces, fileNames],
  )
  return { versions, uploads }
}

async function ensureExactDisposal(
  db: RuntimeDb,
  upload: RuntimeStorageCleanupFixture['uploads'][number],
  objectKey: string,
): Promise<void> {
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM platform.storage_object_disposals
      WHERE client_id = $1 AND environment IS NOT DISTINCT FROM $2 AND tenant_id = $3
        AND owner_namespace = $4 AND object_key = $5
      LIMIT 1`,
    [upload.client_id, upload.environment, upload.tenant_id, upload.owner_namespace, objectKey],
  )
  if (existing.length > 0) return
  await db.query(
    `INSERT INTO platform.storage_object_disposals
      (id, client_id, environment, tenant_id, owner_namespace, object_key, target, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'version', clock_timestamp())`,
    [
      `qa_external_${randomUUID()}`,
      upload.client_id,
      upload.environment,
      upload.tenant_id,
      upload.owner_namespace,
      objectKey,
    ],
  )
}

export async function prepareStorageCleanupFixture(
  db: RuntimeDb,
  uploads: RuntimeStorageCleanupFixture['uploads'],
): Promise<string[]> {
  const registeredKeys = new Set<string>()
  for (const upload of uploads) {
    if (upload.status === 'ready' || upload.status === 'expired') continue
    const keys = new Set(partObjectKeys(upload.parts))
    if (upload.promoted_object_key !== null) keys.add(upload.promoted_object_key)
    for (const objectKey of keys) {
      registeredKeys.add(objectKey)
      await ensureExactDisposal(db, upload, objectKey)
    }
    await db.query(
      `UPDATE platform.asset_uploads SET status = 'expired'
        WHERE id = $1 AND owner_namespace = $2 AND status IN ('pending', 'promoted_pending_registration')`,
      [upload.id, upload.owner_namespace],
    )
  }
  return [...registeredKeys]
}

export async function releaseStorageCleanupFixture(
  db: RuntimeDb,
  versionIds: readonly string[],
  namespaces: readonly string[],
): Promise<void> {
  if (versionIds.length === 0) return
  await db.query(
    `UPDATE platform.asset_ref_holds
        SET state = 'released', released_at = clock_timestamp()
      WHERE version_id = ANY($1::text[]) AND owner_namespace = ANY($2::text[]) AND state = 'active'`,
    [versionIds, namespaces],
  )
  await db.query(
    `UPDATE platform.asset_versions
        SET retention_class = 'temp',
            grace_until = clock_timestamp() - interval '2 seconds',
            retention_until = clock_timestamp() - interval '2 seconds'
      WHERE id = ANY($1::text[]) AND owner_namespace = ANY($2::text[]) AND status = 'ready'`,
    [versionIds, namespaces],
  )
}

export async function storageCleanupResiduals(
  db: RuntimeDb,
  namespaces: readonly string[],
  versionIds: readonly string[],
  objectKeys: readonly string[],
): Promise<RuntimeStorageCleanupResiduals> {
  const rows = await db.query<{ residual_disposals: string; remaining_live: string }>(
    `SELECT
      (SELECT count(*) FROM platform.storage_object_disposals
        WHERE owner_namespace = ANY($1::text[]) AND object_key = ANY($3::text[])) AS residual_disposals,
      (SELECT count(*) FROM platform.asset_versions
        WHERE id = ANY($2::text[]) AND status <> 'deleted') AS remaining_live`,
    [namespaces, versionIds, objectKeys],
  )
  const row = rows[0]
  return {
    residualDisposals: Number(row?.residual_disposals ?? 0),
    remainingLive: Number(row?.remaining_live ?? 0),
  }
}
