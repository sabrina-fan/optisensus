'use client'

import { StateView } from '@optisensus/ui'

import { buildShellNavigation, overviewNavigationKey } from '../../lib/shell-navigation.ts'
import {
  isManagerRole,
  permissionLabel,
  ROLE_LABELS,
  type WorkbenchEntry,
  type WorkspaceEntry,
} from '../../lib/workbench-model.ts'
import { WorkbenchShell } from './WorkbenchShell.tsx'

import { ConnectionDiagnostics } from './ConnectionDiagnostics.tsx'
import { NewProject } from './NewProject.tsx'
import { RecentCanvases } from './ic-start/RecentCanvases.tsx'
import { ProjectThumbnail } from './ProjectThumbnail.tsx'
import { ProjectCover } from './ProjectCover.tsx'
import { projectHref, workbenchNames } from './project-links.ts'
import styles from './home.module.css'

export function WorkbenchView({
  user,
  entry,
  workspaces,
}: {
  user: { id: string; name: string; email: string; platformAdmin: boolean }
  entry: { id: string; protected: boolean }
  workspaces: WorkspaceEntry[]
}) {
  const navigation = buildShellNavigation(workspaces)

  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={overviewNavigationKey()}
      user={{ name: user.name, email: user.email }}
    >
      <section className={styles.home} data-testid="workbench-page">
        <header className={styles.heading}>
          <div>
            <p className="eyebrow">OPTISENSUS　/　STUDIO</p>
            <h1>创作空间</h1>
          </div>
          {user.platformAdmin && (
            <a className="os-button os-button--ghost" href="/admin/bundles">
              资料发布
            </a>
          )}
        </header>
        <WorkspaceDirectory key={user.id} workspaces={workspaces} />
        <footer className={styles.heading}>
          <span data-testid="workbench-user">
            {user.name} · {user.email}
          </span>
          <ConnectionDiagnostics entry={entry} />
        </footer>
      </section>
    </WorkbenchShell>
  )
}

function WorkspaceDirectory({ workspaces }: { workspaces: WorkspaceEntry[] }) {
  return (
    <section aria-label="我的工作空间" data-testid="workspace-list">
      {workspaces.length === 0 ? (
        <StateView
          kind="empty"
          compact
          headingLevel={2}
          testId="workspace-empty"
          title="尚未加入任何工作空间"
          description="请联系空间所有者邀请你加入。"
          className="workspace-empty-state"
        />
      ) : (
        <div className={styles.spaces}>
          <span className={styles.count} data-testid="workspace-count">
            {workspaces.length} 个空间
          </span>
          {workspaces.map((workspace) => (
            <WorkspaceCard key={workspace.id} workspace={workspace} />
          ))}
        </div>
      )}
    </section>
  )
}

function WorkspaceCard({ workspace }: { workspace: WorkspaceEntry }) {
  return (
    <article
      className={styles.space}
      data-testid="workspace-item"
      data-workspace-id={workspace.id}
      data-role={workspace.role}
    >
      <header className="workspace-head">
        <div>
          <h2 data-testid="workspace-name">{workspace.name}</h2>
        </div>
        <div className="workspace-head-actions">
          {isManagerRole(workspace.role) ? (
            <a
              className="os-button os-button--ghost os-button--small"
              href={`/workbench/admin?workspaceId=${encodeURIComponent(workspace.id)}`}
              data-testid="workspace-admin-link"
            >
              管理后台
            </a>
          ) : null}
          <span className="role-badge" data-testid="workspace-role" data-role={workspace.role}>
            {ROLE_LABELS[workspace.role]}
          </span>
        </div>
      </header>
      {workspace.workbenches.length === 0 ? (
        <StateView
          kind="empty"
          compact
          headingLevel={3}
          testId="workbench-empty"
          title="尚未开通任何工作台"
          description="空间所有者开通后，入口会出现在这里。"
          className="workspace-empty-state"
        />
      ) : (
        <div className={styles.grid}>
          {workspace.workbenches.map((entry) => (
            <WorkbenchLinkCard key={entry.workbench} workspace={workspace} entry={entry} />
          ))}
        </div>
      )}
    </article>
  )
}

function WorkbenchLinkCard({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry }) {
  const { workbench, canWrite } = entry
  const workspaceId = workspace.id
  const query = encodeURIComponent(workspaceId)
  return (
    <div
      className={styles.tile}
      data-testid="workbench-link"
      data-workbench={workbench}
      data-workspace-id={workspaceId}
    >
      <a className={styles.destination} href={`/workbench/${workbench}?workspaceId=${query}`}>
        <ProjectCover kind={workbench} />
        <div>
          <strong>{workbenchNames[workbench]}</strong>
          <span aria-hidden="true">↗</span>
        </div>
        <div>
          <span data-testid="workbench-link-label">{entry.label}</span>
          <span data-testid="workbench-permission" data-can-write={String(canWrite)}>
            {permissionLabel(canWrite)}
          </span>
        </div>
      </a>
      <div className={styles.actions}>
        {workbench === 'ic' && (
          <a className="os-button os-button--secondary" href={'/ic-001/canvas?workspaceId=' + query}>
            画布项目
          </a>
        )}
        {canWrite && (
          <NewProject workspaceId={workspaceId} workspaceName={workspace.name} workbench={workbench} />
        )}
      </div>
      <Projects workspaceId={workspaceId} entry={entry} />
      {workbench === 'ic' && <RecentCanvases workspaceId={workspaceId} />}
    </div>
  )
}

function Projects({ workspaceId, entry }: { workspaceId: string; entry: WorkbenchEntry }) {
  const ordered = [...entry.projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  return (
    <ul className={styles.projects} data-testid="project-list">
      {ordered.length === 0 && <li data-testid="project-empty">暂无项目</li>}
      {ordered.map((project) => {
        const action = project.canWrite && entry.canWrite ? '继续创作' : '查看作品'
        return (
          <li key={project.id}>
            <a
              href={projectHref(entry.workbench, workspaceId, project.id)}
              aria-label={action + ' · ' + project.name}
            >
              <ProjectThumbnail workspaceId={workspaceId} kind={entry.workbench} project={project} />
              <span>
                <strong
                  data-testid="project-item"
                  data-project-id={project.id}
                  data-can-write={String(project.canWrite)}
                >
                  {project.name}
                </strong>
                <small>
                  {action} · <time dateTime={project.updatedAt}>{project.updatedAt.slice(0, 10)}</time>
                </small>
              </span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
