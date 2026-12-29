import { useId } from 'react'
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

export function studioPermission(entry: WorkbenchEntry) {
  return (entry.entitlementId ? roleLabel(entry) + ' · ' : '') + permissionLabel(entry.canWrite)
}

export function StudioTools({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry }) {
  const { workbench, canWrite } = entry
  const workspaceId = workspace.id
  const query = encodeURIComponent(workspaceId)
  const target = { workspaceId, workspaceName: workspace.name, workbench }
  const studioId = useId()
  const describedBy = 'space-' + workspaceId + ' ' + studioId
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
          <strong id={studioId}>{workbenchNames[workbench]}</strong>
          <span
            className={entry.label === workbench.toUpperCase() + ' 工作台' ? styles.hidden : undefined}
            data-testid="workbench-link-label"
          >
            {entry.label}
          </span>
          <span
            className={styles.permission}
            data-testid="workbench-permission"
            data-can-write={String(canWrite)}
          >
            {studioPermission(entry)}
          </span>
        </span>
      </a>
      <div className={styles.actions}>
        {entry.canManageMembers && (
          <a
            className="os-button os-button--ghost"
            title="成员管理"
            aria-label="成员管理"
            aria-describedby={describedBy}
            href={'/admin/roles?space=' + query + '&only=' + workbench}
          >
            <MembersIcon />
          </a>
        )}
        <div className={styles.creation}>
          {workbench === 'ic' && (
            <a className="os-button os-button--ghost" href={'/ic-001/canvas?workspaceId=' + query}>
              画布库
            </a>
          )}
          {canWrite && <NewProject {...target} describedBy={describedBy} />}
        </div>
      </div>
    </div>
  )
}

function MembersIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
    >
      <circle cx="9" cy="8" r="4" />
      <path d="M2 20v-1a7 5 0 0 1 14 0v1M16 4a4 4 0 0 1 0 8m2 3q4 1 4 5" />
    </svg>
  )
}
