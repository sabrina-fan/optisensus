import { adminSqlExecute, adminSqlSelect } from '../src/admin-sql.mts'

const ISO_UTC = `to_char(%s, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

function iso(field: string): string {
  return ISO_UTC.replace('%s', field)
}

function tsParam(value: Date | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toISOString()
}

export type OutboxRecoveryProbe = {
  id: string
  status: string
  attempts: number
  maxAttempts: number
  leaseOwner: string | null
  leaseToken: string | null
  leaseExpiresAt: string | null
  nextAttemptAt: string | null
  lastErrorCode: string | null
  deadLetteredAt: string | null
  completedAt: string | null
}

export type RecoveryOutboxSeed = {
  id: string
  workspaceId: string
  ownerNamespace: string
  platformVersionId: string
  holderId: string
  workbench?: string
  operation?: string
  status?: string
  attempts?: number
  maxAttempts?: number
  nextAttemptAt?: Date | null
  leaseOwner?: string | null
  leaseToken?: string | null
  leaseExpiresAt?: Date | null
  lastErrorCode?: string | null
  deadLetteredAt?: Date | null
}

type RecoveryRow = {
  id: string
  status: string
  attempts: number
  maxAttempts: number
  leaseOwner: string | null
  leaseToken: string | null
  leaseExpiresAt: string | null
  nextAttemptAt: string | null
  lastErrorCode: string | null
  deadLetteredAt: string | null
  completedAt: string | null
}

function recoverySelect(table: string): string {
  return `SELECT id, status, attempts, max_attempts AS "maxAttempts",
    lease_owner AS "leaseOwner", lease_token AS "leaseToken",
    ${iso('lease_expires_at')} AS "leaseExpiresAt",
    ${iso('next_attempt_at')} AS "nextAttemptAt",
    last_error_code AS "lastErrorCode",
    ${iso('dead_lettered_at')} AS "deadLetteredAt",
    ${iso('completed_at')} AS "completedAt"
    FROM "business"."${table}" WHERE id = $1`
}

function recoveryProbe(row: RecoveryRow): OutboxRecoveryProbe {
  return {
    id: row.id,
    status: row.status,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.maxAttempts),
    leaseOwner: row.leaseOwner,
    leaseToken: row.leaseToken,
    leaseExpiresAt: row.leaseExpiresAt,
    nextAttemptAt: row.nextAttemptAt,
    lastErrorCode: row.lastErrorCode,
    deadLetteredAt: row.deadLetteredAt,
    completedAt: row.completedAt,
  }
}

export async function readAssetOutboxRecovery(
  adminUrl: string,
  id: string,
): Promise<OutboxRecoveryProbe | null> {
  const rows = await adminSqlSelect<RecoveryRow>(adminUrl, recoverySelect('asset_hold_outbox'), [id])
  const row = rows[0]
  return row === undefined ? null : recoveryProbe(row)
}

export async function readJmOutboxRecovery(
  adminUrl: string,
  id: string,
): Promise<OutboxRecoveryProbe | null> {
  const rows = await adminSqlSelect<RecoveryRow>(adminUrl, recoverySelect('jm_hold_outbox'), [id])
  const row = rows[0]
  return row === undefined ? null : recoveryProbe(row)
}

function seedArgs(input: RecoveryOutboxSeed): unknown[] {
  return [
    input.id,
    input.workspaceId,
    input.ownerNamespace,
    input.platformVersionId,
    input.holderId,
    input.operation ?? 'release',
    input.status ?? 'pending',
    input.attempts ?? 0,
    input.maxAttempts ?? 3,
    input.leaseOwner ?? null,
    input.leaseToken ?? null,
    tsParam(input.leaseExpiresAt),
    tsParam(input.nextAttemptAt),
    input.lastErrorCode ?? null,
    tsParam(input.deadLetteredAt),
  ]
}

export async function seedAssetOutboxRecovery(adminUrl: string, input: RecoveryOutboxSeed): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO "business"."asset_hold_outbox"
      (id, workspace_id, owner_namespace, platform_version_id, holder_id, operation, status,
       attempts, max_attempts, lease_owner, lease_token,
       lease_expires_at, next_attempt_at, last_error_code, dead_lettered_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
       $12::timestamptz AT TIME ZONE 'UTC', $13::timestamptz AT TIME ZONE 'UTC', $14,
       $15::timestamptz AT TIME ZONE 'UTC', now(), now())`,
    seedArgs(input),
  )
}

export async function seedJmOutboxRecovery(adminUrl: string, input: RecoveryOutboxSeed): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO "business"."jm_hold_outbox"
      (id, workspace_id, owner_namespace, workbench, platform_version_id, holder_id, operation, status,
       attempts, max_attempts, lease_owner, lease_token,
       lease_expires_at, next_attempt_at, last_error_code, dead_lettered_at, created_at, updated_at)
     VALUES ($1, $2, $3, $16, $4, $5, $6, $7, $8, $9, $10, $11,
       $12::timestamptz AT TIME ZONE 'UTC', $13::timestamptz AT TIME ZONE 'UTC', $14,
       $15::timestamptz AT TIME ZONE 'UTC', now(), now())`,
    [...seedArgs(input), input.workbench ?? 'jm'],
  )
}

export type TaskLeaseProbe = {
  status: string
  localAttempts: number
  executionId: string | null
  executionStatus: string | null
  usageId: string | null
  leaseOwner: string | null
  leaseToken: string | null
  leaseExpiresAt: string | null
  version: number
}

export async function readTaskLeaseProbe(adminUrl: string, taskId: string): Promise<TaskLeaseProbe> {
  const rows = await adminSqlSelect<TaskLeaseProbe>(
    adminUrl,
    `SELECT status, local_attempts AS "localAttempts", execution_id AS "executionId",
       execution_status AS "executionStatus", usage_id AS "usageId",
       lease_owner AS "leaseOwner", lease_token AS "leaseToken",
       ${iso('lease_expires_at')} AS "leaseExpiresAt", version
     FROM "business"."business_tasks" WHERE id = $1`,
    [taskId],
  )
  const row = rows[0]
  if (row === undefined) throw new Error(`任务不存在: ${taskId}`)
  return {
    status: row.status,
    localAttempts: Number(row.localAttempts),
    executionId: row.executionId,
    executionStatus: row.executionStatus,
    usageId: row.usageId,
    leaseOwner: row.leaseOwner,
    leaseToken: row.leaseToken,
    leaseExpiresAt: row.leaseExpiresAt,
    version: Number(row.version),
  }
}

export async function setTaskLeaseProbe(
  adminUrl: string,
  taskId: string,
  input: {
    owner?: string | null
    token?: string | null
    expiresAt?: Date | null
    status?: string
    leaseOwner?: string | null
    leaseToken?: string | null
  },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."business_tasks"
     SET lease_owner = $2,
         lease_token = $3,
         lease_expires_at = $4::timestamptz AT TIME ZONE 'UTC',
         status = COALESCE($5, status)
     WHERE id = $1`,
    [
      taskId,
      input.owner ?? input.leaseOwner ?? null,
      input.token ?? input.leaseToken ?? null,
      tsParam(input.expiresAt),
      input.status ?? null,
    ],
  )
}

export async function setTaskStatusProbe(adminUrl: string, taskId: string, status: string): Promise<void> {
  await adminSqlExecute(adminUrl, `UPDATE "business"."business_tasks" SET status = $2 WHERE id = $1`, [
    taskId,
    status,
  ])
}

export async function setAssetOutboxLeaseProbe(
  adminUrl: string,
  id: string,
  input: { owner: string | null; token: string | null; expiresAt: Date | null },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."asset_hold_outbox"
     SET lease_owner = $2, lease_token = $3,
         lease_expires_at = $4::timestamptz AT TIME ZONE 'UTC', updated_at = now()
     WHERE id = $1`,
    [id, input.owner, input.token, tsParam(input.expiresAt)],
  )
}

export async function setJmOutboxLeaseProbe(
  adminUrl: string,
  id: string,
  input: { owner: string | null; token: string | null; expiresAt: Date | null },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `UPDATE "business"."jm_hold_outbox"
     SET lease_owner = $2, lease_token = $3,
         lease_expires_at = $4::timestamptz AT TIME ZONE 'UTC', updated_at = now()
     WHERE id = $1`,
    [id, input.owner, input.token, tsParam(input.expiresAt)],
  )
}

export async function rejectNewSettlementEvents(adminUrl: string, enabled: boolean): Promise<void> {
  const sql = enabled
    ? "ALTER TABLE business.business_task_events ADD CONSTRAINT fault_no_settlement CHECK (type <> 'task.budget_settled') NOT VALID"
    : 'ALTER TABLE business.business_task_events DROP CONSTRAINT fault_no_settlement'
  await adminSqlExecute(adminUrl, sql)
}
