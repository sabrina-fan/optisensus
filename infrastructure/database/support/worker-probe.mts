import { adminSqlExecute, adminSqlSelect } from '../src/admin-sql.mts'

export type TaskWorkerProbe = {
  status: string
  localAttempts: number
  executionId: string | null
  leaseOwner: string | null
  leaseExpiresAt: string | null
  executionReboundAt: string | null
  version: number
  submitStatus: string | null
  submitAttempts: number | null
}

export type OutboxProbe = {
  id: string
  status: string
  attempts: number
  leaseOwner: string | null
  leaseExpiresAt: string | null
  completedAt: string | null
}

type TaskProbeRow = {
  status: string
  localAttempts: number
  executionId: string | null
  leaseOwner: string | null
  leaseExpiresAt: string | null
  executionReboundAt: string | null
  version: number
  submitStatus: string | null
  submitAttempts: number | null
}

const ISO_UTC = `to_char(%s, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

function iso(field: string): string {
  return ISO_UTC.replace('%s', field)
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  return Number(value)
}

export async function readTaskWorkerState(adminUrl: string, taskId: string): Promise<TaskWorkerProbe> {
  const rows = await adminSqlSelect<TaskProbeRow>(
    adminUrl,
    `SELECT t.status, t.local_attempts AS "localAttempts", t.execution_id AS "executionId",
       t.lease_owner AS "leaseOwner", ${iso('t.lease_expires_at')} AS "leaseExpiresAt",
       ${iso('t.execution_rebound_at')} AS "executionReboundAt", t.version,
       o.status AS "submitStatus", o.attempts AS "submitAttempts"
     FROM "business"."business_tasks" t
     LEFT JOIN "business"."business_task_outbox" o
       ON o.task_id = t.id AND o.operation = 'submit'
     WHERE t.id = $1`,
    [taskId],
  )
  const row = rows[0]
  if (row === undefined) throw new Error(`任务不存在: ${taskId}`)
  return {
    status: row.status,
    localAttempts: Number(row.localAttempts),
    executionId: row.executionId,
    leaseOwner: row.leaseOwner,
    leaseExpiresAt: row.leaseExpiresAt,
    executionReboundAt: row.executionReboundAt,
    version: Number(row.version),
    submitStatus: row.submitStatus,
    submitAttempts: nullableNumber(row.submitAttempts),
  }
}

export async function setTaskLease(
  adminUrl: string,
  taskId: string,
  lease: { owner: string | null; expiresAt: Date | null },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."business_tasks"
     SET lease_owner = $2,
         lease_expires_at = $3::timestamptz AT TIME ZONE 'UTC'
     WHERE id = $1`,
    [taskId, lease.owner, lease.expiresAt === null ? null : lease.expiresAt.toISOString()],
  )
}

export async function setTaskCancelRequested(adminUrl: string, taskId: string): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."business_tasks"
     SET cancel_requested = true, cancel_state = 'requested'
     WHERE id = $1 AND status NOT IN ('succeeded', 'failed', 'cancelled', 'rejected', 'expired')`,
    [taskId],
  )
}

type OutboxSeed = {
  id: string
  workspaceId: string
  ownerNamespace: string
  platformVersionId: string
  holderId: string
  operation?: string
  status?: string
  attempts?: number
  leaseOwner?: string | null
  leaseExpiresAt?: Date | null
  workbench?: string
}

function outboxArgs(input: OutboxSeed): unknown[] {
  return [
    input.id,
    input.workspaceId,
    input.ownerNamespace,
    input.platformVersionId,
    input.holderId,
    input.operation ?? 'release',
    input.status ?? 'pending',
    input.attempts ?? 0,
    input.leaseOwner ?? null,
    input.leaseExpiresAt === null || input.leaseExpiresAt === undefined
      ? null
      : input.leaseExpiresAt.toISOString(),
  ]
}

export async function seedAssetOutbox(adminUrl: string, input: OutboxSeed): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO "business"."asset_hold_outbox"
       (id, workspace_id, owner_namespace, platform_version_id, holder_id, operation, status,
        attempts, lease_owner, lease_expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz AT TIME ZONE 'UTC', now(), now())`,
    outboxArgs(input),
  )
}

export async function readAssetOutbox(adminUrl: string, id: string): Promise<OutboxProbe | null> {
  const rows = await adminSqlSelect<{
    id: string
    status: string
    attempts: number
    leaseOwner: string | null
    leaseExpiresAt: string | null
    completedAt: string | null
  }>(
    adminUrl,
    `SELECT id, status, attempts, lease_owner AS "leaseOwner",
       ${iso('lease_expires_at')} AS "leaseExpiresAt",
       ${iso('completed_at')} AS "completedAt"
     FROM "business"."asset_hold_outbox" WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (row === undefined) return null
  return {
    id: row.id,
    status: row.status,
    attempts: Number(row.attempts),
    leaseOwner: row.leaseOwner,
    leaseExpiresAt: row.leaseExpiresAt,
    completedAt: row.completedAt,
  }
}

export async function setAssetOutboxLease(
  adminUrl: string,
  id: string,
  lease: { owner: string | null; expiresAt: Date | null },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."asset_hold_outbox"
     SET lease_owner = $2, lease_expires_at = $3::timestamptz AT TIME ZONE 'UTC'
     WHERE id = $1`,
    [id, lease.owner, lease.expiresAt === null ? null : lease.expiresAt.toISOString()],
  )
}

export async function seedJmOutbox(adminUrl: string, input: OutboxSeed): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO "business"."jm_hold_outbox"
       (id, workspace_id, owner_namespace, workbench, platform_version_id, holder_id, operation, status,
        attempts, lease_owner, lease_expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, $11, $4, $5, $6, $7, $8, $9, $10::timestamptz AT TIME ZONE 'UTC', now(), now())`,
    [...outboxArgs(input), input.workbench ?? 'jm'],
  )
}

export async function readJmOutbox(adminUrl: string, id: string): Promise<OutboxProbe | null> {
  const rows = await adminSqlSelect<{
    id: string
    status: string
    attempts: number
    leaseOwner: string | null
    leaseExpiresAt: string | null
    completedAt: string | null
  }>(
    adminUrl,
    `SELECT id, status, attempts, lease_owner AS "leaseOwner",
       ${iso('lease_expires_at')} AS "leaseExpiresAt",
       ${iso('completed_at')} AS "completedAt"
     FROM "business"."jm_hold_outbox" WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (row === undefined) return null
  return {
    id: row.id,
    status: row.status,
    attempts: Number(row.attempts),
    leaseOwner: row.leaseOwner,
    leaseExpiresAt: row.leaseExpiresAt,
    completedAt: row.completedAt,
  }
}

export async function setJmOutboxLease(
  adminUrl: string,
  id: string,
  lease: { owner: string | null; expiresAt: Date | null },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."jm_hold_outbox"
     SET lease_owner = $2, lease_expires_at = $3::timestamptz AT TIME ZONE 'UTC'
     WHERE id = $1`,
    [id, lease.owner, lease.expiresAt === null ? null : lease.expiresAt.toISOString()],
  )
}

export async function seedDepthOutbox(adminUrl: string, input: OutboxSeed): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO "business"."depth_hold_outbox"
       (id, workspace_id, owner_namespace, workbench, platform_version_id, holder_id, operation, status,
        attempts, lease_owner, lease_expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, 'ic', $4, $5, $6, $7, $8, $9, $10::timestamptz AT TIME ZONE 'UTC', now(), now())`,
    outboxArgs(input),
  )
}

export async function readDepthOutbox(adminUrl: string, id: string): Promise<OutboxProbe | null> {
  const rows = await adminSqlSelect<{
    id: string
    status: string
    attempts: number
    leaseOwner: string | null
    leaseExpiresAt: string | null
    completedAt: string | null
  }>(
    adminUrl,
    `SELECT id, status, attempts, lease_owner AS "leaseOwner",
       ${iso('lease_expires_at')} AS "leaseExpiresAt",
       ${iso('completed_at')} AS "completedAt"
     FROM "business"."depth_hold_outbox" WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (row === undefined) return null
  return {
    id: row.id,
    status: row.status,
    attempts: Number(row.attempts),
    leaseOwner: row.leaseOwner,
    leaseExpiresAt: row.leaseExpiresAt,
    completedAt: row.completedAt,
  }
}
