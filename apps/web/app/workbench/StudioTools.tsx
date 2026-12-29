import {
  roleLabel,
  permissionLabel,
  type WorkbenchEntry,
  type WorkspaceEntry,
} from '../../lib/workbench-model.ts'
import { NewProject } from './NewProject.tsx'
import { StudioMark } from './StudioPoster.tsx'
import { workbenchNames } from '../../lib/workbench-names.ts'
import styles from './home.module.css'

export function StudioTools({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry }) {
  const { workbench, canWrite } = entry
  const workspaceId = workspace.id
  const query = encodeURIComponent(workspaceId)
  return (
    <div
      className={styles.tools}
      data-testid="workbench-link"
      data-workbench={workbench}
      data-workspace-id={workspaceId}
    >
      <a className={styles.destination} href={`/workbench/${workbench}?workspaceId=${query}`}>
        <StudioMark kind={workbench} />
        <span className={styles.studioInfo}>
          <strong>{workbenchNames[workbench]}</strong>
          <span
            className={entry.label === workbench.toUpperCase() + ' 工作台' ? styles.hidden : undefined}
            data-testid="workbench-link-label"
          >
            {entry.label}
          </span>
          <span data-testid="workbench-permission" data-can-write={String(canWrite)}>
            {entry.entitlementId ? roleLabel(entry) + ' · ' : ''}
            {permissionLabel(canWrite)}
          </span>
        </span>
        <span aria-hidden="true">↗</span>
      </a>
      <div className={styles.actions}>
        {entry.canManageMembers && (
          <a
            className="os-button os-button--ghost"
            href={'/admin/roles?space=' + query + '&only=' + workbench}
          >
            成员管理
          </a>
        )}
        <div className={styles.creation}>
          {workbench === 'ic' && (
            <a className="os-button os-button--ghost" href={'/ic-001/canvas?workspaceId=' + query}>
              画布库
            </a>
          )}
          {canWrite && (
            <NewProject workspaceId={workspaceId} workspaceName={workspace.name} workbench={workbench} />
          )}
        </div>
      </div>
    </div>
  )
}
