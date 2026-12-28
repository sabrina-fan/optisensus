import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { adminSqlExecute, adminSqlSelect } from '../src/admin-sql.mts'

export type Ic011AssistantChangeSeed = {
  workspaceId: string
  ownerNamespace: string
  userId: string
  canvasId: string
  grantId: string
  nodeId: string
  baseVersion: number
  beforeDocument: unknown
  afterDocument: unknown
  status: 'pending' | 'applied'
  appliedVersion?: number
}

export async function seedIc011AssistantChange(
  adminUrl: string,
  input: Ic011AssistantChangeSeed,
): Promise<string> {
  const changeId = `chg_${randomUUID()}`
  const operations = JSON.stringify([
    {
      tool: 'delete_node',
      kind: 'write',
      targetIds: [input.nodeId],
      summary: '删除授权节点',
      source: 'direct',
    },
  ])
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO business.canvas_assistant_changes
      (id, workspace_id, owner_namespace, workbench, user_id, canvas_id, grant_id,
       base_version, status, summary, operations, before_document, after_document,
       applied_version, created_at, updated_at, confirmed_at, undone_at)
     VALUES ($1, $2, $3, 'ic', $4, $5, $6, $7, $8, '删除授权节点',
       $9::jsonb, $10::jsonb, $11::jsonb, $12, now(), now(), $13, NULL)`,
    [
      changeId,
      input.workspaceId,
      input.ownerNamespace,
      input.userId,
      input.canvasId,
      input.grantId,
      input.baseVersion,
      input.status,
      operations,
      JSON.stringify(input.beforeDocument),
      JSON.stringify(input.afterDocument),
      input.appliedVersion ?? null,
      input.status === 'applied' ? new Date().toISOString() : null,
    ],
  )
  return changeId
}

export async function installIc011ReceiptFailureTrigger(
  adminUrl: string,
  userId: string,
): Promise<() => Promise<void>> {
  assert.match(userId, /^[A-Za-z0-9._:-]+$/u)
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
  const functionName = `optisensus_test_ic011_receipt_${suffix}`
  const triggerName = `trg_${functionName}`
  await adminSqlExecute(
    adminUrl,
    `CREATE FUNCTION business.${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF NEW.user_id = '${userId}' THEN
         RAISE EXCEPTION 'synthetic IC-011 receipt failure' USING ERRCODE = 'P0001';
       END IF;
       RETURN NEW;
     END;
     $$`,
  )
  await adminSqlExecute(
    adminUrl,
    `CREATE TRIGGER ${triggerName} BEFORE INSERT OR UPDATE ON business.personal_asset_sync_states
     FOR EACH ROW EXECUTE FUNCTION business.${functionName}()`,
  )
  return async () => {
    await adminSqlExecute(
      adminUrl,
      `DROP TRIGGER IF EXISTS ${triggerName} ON business.personal_asset_sync_states`,
    )
    await adminSqlExecute(adminUrl, `DROP FUNCTION IF EXISTS business.${functionName}()`)
  }
}

export async function installIc011AssetConflictTrigger(
  adminUrl: string,
  projectId: string,
  conflictingAssetId: string,
): Promise<() => Promise<void>> {
  assert.match(projectId, /^[A-Za-z0-9._:-]+$/u)
  assert.match(conflictingAssetId, /^[A-Za-z0-9._:-]+$/u)
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
  const functionName = `optisensus_test_ic011_conflict_${suffix}`
  const triggerName = `trg_${functionName}`
  await adminSqlExecute(
    adminUrl,
    `CREATE FUNCTION business.${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF NEW.project_id = '${projectId}' THEN NEW.id := '${conflictingAssetId}'; END IF;
       RETURN NEW;
     END;
     $$`,
  )
  await adminSqlExecute(
    adminUrl,
    `CREATE TRIGGER ${triggerName} BEFORE INSERT ON business.assets
     FOR EACH ROW EXECUTE FUNCTION business.${functionName}()`,
  )
  return async () => {
    await adminSqlExecute(adminUrl, `DROP TRIGGER IF EXISTS ${triggerName} ON business.assets`)
    await adminSqlExecute(adminUrl, `DROP FUNCTION IF EXISTS business.${functionName}()`)
  }
}

export async function installIc011OutboxUpdateFailureTrigger(
  adminUrl: string,
  holderId: string,
): Promise<() => Promise<void>> {
  assert.match(holderId, /^[A-Za-z0-9._:-]+$/u)
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
  const functionName = `optisensus_test_ic011_outbox_${suffix}`
  const triggerName = `trg_${functionName}`
  await adminSqlExecute(
    adminUrl,
    `CREATE FUNCTION business.${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF OLD.holder_id = '${holderId}' THEN
         RAISE EXCEPTION 'synthetic IC-011 outbox update failure' USING ERRCODE = 'P0001';
       END IF;
       RETURN NEW;
     END;
     $$`,
  )
  await adminSqlExecute(
    adminUrl,
    `CREATE TRIGGER ${triggerName} BEFORE UPDATE ON business.asset_hold_outbox
     FOR EACH ROW EXECUTE FUNCTION business.${functionName}()`,
  )
  return async () => {
    await adminSqlExecute(adminUrl, `DROP TRIGGER IF EXISTS ${triggerName} ON business.asset_hold_outbox`)
    await adminSqlExecute(adminUrl, `DROP FUNCTION IF EXISTS business.${functionName}()`)
  }
}

export async function readIc011StoredReceipt(
  adminUrl: string,
  key: { workspaceId: string; ownerNamespace: string; userId: string },
): Promise<{ digest: string; revision: number; entryCount: number }> {
  const rows = await adminSqlSelect<{ digest: string; revision: number; entryCount: number }>(
    adminUrl,
    `SELECT digest, revision, entry_count AS "entryCount"
     FROM business.personal_asset_sync_states
     WHERE workspace_id = $1 AND owner_namespace = $2 AND workbench = 'ic' AND user_id = $3`,
    [key.workspaceId, key.ownerNamespace, key.userId],
  )
  const row = rows[0]
  assert.ok(row)
  return { digest: row.digest, revision: Number(row.revision), entryCount: Number(row.entryCount) }
}

export async function readIc011PersonalReferenceById(
  adminUrl: string,
  id: string,
): Promise<{ id: string; generation: number; holderId: string; state: string } | undefined> {
  const rows = await adminSqlSelect<{
    id: string
    generation: number
    holderId: string
    state: string
  }>(
    adminUrl,
    `SELECT id, generation, holder_id AS "holderId", state
     FROM business.personal_asset_references
     WHERE id = $1`,
    [id],
  )
  return rows[0]
}

export async function findIc011PersonalReferenceByTarget(
  adminUrl: string,
  input: { workspaceId: string; ownerNamespace: string; userId: string; target: string },
): Promise<{ generation: number; holderId: string } | undefined> {
  const rows = await adminSqlSelect<{ generation: number; holderId: string }>(
    adminUrl,
    `SELECT generation, holder_id AS "holderId"
     FROM business.personal_asset_references
     WHERE workspace_id = $1 AND owner_namespace = $2 AND user_id = $3
       AND target = $4`,
    [input.workspaceId, input.ownerNamespace, input.userId, input.target],
  )
  return rows[0]
}

export async function insertIc011AssetOutbox(
  adminUrl: string,
  input: {
    id: string
    workspaceId: string
    ownerNamespace: string
    platformVersionId: string
    holderId: string
  },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO business.asset_hold_outbox
      (id, workspace_id, owner_namespace, platform_version_id, holder_id,
       operation, status, attempts, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'release', 'pending', 0, now(), now())`,
    [input.id, input.workspaceId, input.ownerNamespace, input.platformVersionId, input.holderId],
  )
}

export async function readIc011AssetOutboxStatus(adminUrl: string, id: string): Promise<string | undefined> {
  const rows = await adminSqlSelect<{ status: string }>(
    adminUrl,
    `SELECT status FROM business.asset_hold_outbox WHERE id = $1`,
    [id],
  )
  return rows[0]?.status
}

export async function readIc011PendingAssetOutboxesByHolderPrefix(
  adminUrl: string,
  input: { workspaceId: string; ownerNamespace: string; holderPrefix: string },
): Promise<
  Array<{
    id: string
    holderId: string
    status: string
    leaseOwner: string | null
    leaseExpiresAt: Date | null
  }>
> {
  return adminSqlSelect<{
    id: string
    holderId: string
    status: string
    leaseOwner: string | null
    leaseExpiresAt: Date | null
  }>(
    adminUrl,
    `SELECT id, holder_id AS "holderId", status,
            lease_owner AS "leaseOwner", lease_expires_at AS "leaseExpiresAt"
     FROM business.asset_hold_outbox
     WHERE workspace_id = $1 AND owner_namespace = $2 AND status = 'pending'
       AND left(holder_id, char_length($3)) = $3
     ORDER BY id`,
    [input.workspaceId, input.ownerNamespace, input.holderPrefix],
  )
}

export async function readIc011PendingAssetOutboxes(
  adminUrl: string,
  input: { workspaceId: string; ownerNamespace: string },
): Promise<
  Array<{
    id: string
    platformVersionId: string
    holderId: string
    status: string
    leaseOwner: string | null
    leaseExpiresAt: Date | null
  }>
> {
  return adminSqlSelect<{
    id: string
    platformVersionId: string
    holderId: string
    status: string
    leaseOwner: string | null
    leaseExpiresAt: Date | null
  }>(
    adminUrl,
    `SELECT id, platform_version_id AS "platformVersionId", holder_id AS "holderId", status,
            lease_owner AS "leaseOwner", lease_expires_at AS "leaseExpiresAt"
     FROM business.asset_hold_outbox
     WHERE workspace_id = $1 AND owner_namespace = $2 AND status = 'pending'
     ORDER BY id`,
    [input.workspaceId, input.ownerNamespace],
  )
}

export async function findIc011PendingAssetOutboxes(
  adminUrl: string,
  input: { workspaceId: string; ownerNamespace: string },
): Promise<Array<{ holderId: string; platformVersionId: string; status: string }>> {
  return adminSqlSelect<{ holderId: string; platformVersionId: string; status: string }>(
    adminUrl,
    `SELECT holder_id AS "holderId", platform_version_id AS "platformVersionId", status
     FROM business.asset_hold_outbox
     WHERE workspace_id = $1 AND owner_namespace = $2 AND status = 'pending'`,
    [input.workspaceId, input.ownerNamespace],
  )
}

export async function insertIc011PersonalReference(
  adminUrl: string,
  input: {
    id: string
    workspaceId: string
    ownerNamespace: string
    userId: string
    entryId: string
    assetVersionId: string | null
    target: string
    holderId: string
    state?: 'active' | 'released'
    generation?: number
  },
): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO business.personal_asset_references
      (id, workspace_id, owner_namespace, workbench, user_id, entry_id,
       asset_version_id, target, holder_id, state, generation, created_at, updated_at)
     VALUES ($1, $2, $3, 'ic', $4, $5, $6, $7, $8, $9, $10, now(), now())`,
    [
      input.id,
      input.workspaceId,
      input.ownerNamespace,
      input.userId,
      input.entryId,
      input.assetVersionId,
      input.target,
      input.holderId,
      input.state ?? 'active',
      input.generation ?? 1,
    ],
  )
}

export async function readIc011PersonalReferenceState(
  adminUrl: string,
  id: string,
): Promise<string | undefined> {
  const rows = await adminSqlSelect<{ state: string }>(
    adminUrl,
    `SELECT state FROM business.personal_asset_references WHERE id = $1`,
    [id],
  )
  return rows[0]?.state
}
