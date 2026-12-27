import { adminSqlExecute, adminSqlSelect } from '@optisensus/database'

export async function seedFailedPreviewHold(
  adminUrl: string,
  values: { workspaceId: string; namespace: string; versionId: string; holderId: string },
) {
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO business.jm_hold_outbox
    (id, workspace_id, owner_namespace, workbench, platform_version_id, holder_id, operation, status, attempts, updated_at)
    VALUES ('obx_preview',$1,$2,'jm',$3,$4,'release','dead',1,NOW())`,
    [values.workspaceId, values.namespace, values.versionId, values.holderId],
  )
}

export async function readPurgeAudit(adminUrl: string, taskId: string) {
  return adminSqlSelect<{ state: string; drafts: number }>(
    adminUrl,
    'SELECT state, (SELECT count(*)::int FROM business.jm_editor_drafts WHERE task_id=$1) AS drafts FROM business.jm_task_deletions WHERE task_id=$1',
    [taskId],
  )
}

export async function readPurgeProgress(adminUrl: string, taskId: string) {
  const [row] = await adminSqlSelect<{ state: string; trace: { action: string }[]; refs: number }>(
    adminUrl,
    `SELECT state, trace,
   (SELECT count(*)::int FROM business.jm_task_references WHERE task_id=$1) AS refs
   FROM business.jm_task_deletions WHERE task_id=$1`,
    [taskId],
  )
  if (!row) throw new Error('未找到清理记录')
  return { state: row.state, actions: row.trace.map((entry) => entry.action), refs: row.refs }
}

export async function expirePurgeLease(adminUrl: string, taskId: string) {
  await adminSqlExecute(
    adminUrl,
    `UPDATE business.jm_task_deletions
    SET updated_at=updated_at-interval '1 hour', purge_started_at=purge_started_at-interval '1 hour'
    WHERE task_id=$1 AND state='purging' AND purge_started_at IS NOT NULL`,
    [taskId],
  )
}
