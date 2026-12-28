'use client'

import { StateView } from '@optisensus/ui'

import { buildShellNavigation, overviewNavigationKey } from '../../lib/shell-navigation.ts'
import {
  roleLabel,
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
import { StudioMark, StudioPoster } from './StudioPoster.tsx'
import { orderedWorkbenches, workbenchNames } from '../../lib/workbench-names.ts'
import { projectHref } from './project-links.ts'
import { useProjectReturn } from './use-project-return.ts'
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
  const projectList = useProjectReturn(user.id)
  // 旧诊断只检查默认命名空间，不能用于判断逐台授权的工作空间。
  const showLegacyProbe = user.platformAdmin || !workspaces.some((space) => space.role === null)

  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={overviewNavigationKey()}
      user={{ name: user.name, email: user.email }}
    >
      <section ref={projectList} className={styles.home} data-testid="workbench-page">
        <header className={styles.heading}>
          <div>
            <p className={styles.eyebrow}>OPTISENSUS　/　STUDIO</p>
            <h1>创作空间</h1>
          </div>
          {user.platformAdmin && (
            <a className="os-button os-button--secondary" href="/admin/roles">
              平台权限管理
            </a>
          )}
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
          {showLegacyProbe && <ConnectionDiagnostics entry={entry} />}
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
          description="请联系平台管理员分配工作台权限。"
          className="workspace-empty-state"
        />
      ) : (
        <div className={styles.spaces}>
          {workspaces.length > 1 && (
            <span className={styles.count} data-testid="workspace-count">
              {workspaces.length} 个空间
            </span>
          )}
          {workspaces.map((workspace) => (
            <WorkspaceCard key={workspace.id} workspace={workspace} />
          ))}
        </div>
      )}
    </section>
  )
}

function WorkspaceCard({ workspace }: { workspace: WorkspaceEntry }) {
  const entries = orderedWorkbenches(workspace.workbenches)
  return (
    <article
      className={styles.space}
      data-testid="workspace-item"
      data-workspace-id={workspace.id}
      data-role={workspace.role}
    >
      <header className={styles.spaceHead}>
        <h2 data-testid="workspace-name">{workspace.name}</h2>
        <span data-testid="workspace-role" data-role={workspace.role}>
          {workspace.role ? ROLE_LABELS[workspace.role] : '逐台授权'}
        </span>
        {isManagerRole(workspace.role) ? (
          <a
            className="os-button os-button--ghost os-button--small"
            href={`/workbench/admin?workspaceId=${encodeURIComponent(workspace.id)}`}
            data-testid="workspace-admin-link"
          >
            管理后台
          </a>
        ) : null}
      </header>
      {workspace.workbenches.length === 0 ? (
        <StateView
          kind="empty"
          compact
          headingLevel={3}
          testId="workbench-empty"
          title="尚未开通任何工作台"
          description="管理员开通后，入口会出现在这里。"
          className="workspace-empty-state"
        />
      ) : (
        <>
          <div className={styles.grid}>
            {entries.map((entry) => (
              <WorkbenchLinkCard key={entry.workbench} workspace={workspace} entry={entry} />
            ))}
          </div>
          <section className={styles.recent} aria-label="继续创作">
            <header>
              <h3>继续创作</h3>
              <span>最近项目</span>
            </header>
            {entries.some((entry) => entry.workbench === 'ic') && (
              <RecentCanvases workspaceId={workspace.id} />
            )}
            {entries.map((entry) => (
              <Projects key={entry.workbench} workspaceId={workspace.id} entry={entry} />
            ))}
          </section>
        </>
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
        <StudioPoster kind={workbench} />
        <StudioMark kind={workbench} />
        <strong>{workbenchNames[workbench]}</strong>
        <span className={styles.meta} data-testid="workbench-link-label">
          {entry.label}
        </span>
        <span data-testid="workbench-permission" data-can-write={String(canWrite)}>
          {entry.entitlementId ? roleLabel(entry) + ' · ' : ''}
          {permissionLabel(canWrite)}
        </span>
        <span aria-hidden="true">↗</span>
      </a>
      <div className={styles.actions}>
        {workbench === 'ic' && (
          <a className="os-button os-button--secondary" href={'/ic-001/canvas?workspaceId=' + query}>
            画布库
          </a>
        )}
        {entry.canManageMembers && (
          <a href={'/admin/roles?space=' + query + '&only=' + workbench}>成员管理</a>
        )}
        {canWrite && (
          <NewProject workspaceId={workspaceId} workspaceName={workspace.name} workbench={workbench} />
        )}
      </div>
    </div>
  )
}

function Projects({ workspaceId, entry }: { workspaceId: string; entry: WorkbenchEntry }) {
  const ordered = [...entry.projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  const kind = { ic: '图片工作流', cy: '工程剪辑', jm: '口播与带看' }[entry.workbench]
  return (
    <ul
      className={styles.projects}
      aria-label={kind}
      data-testid="project-list"
      data-workbench={entry.workbench}
      data-workspace-id={workspaceId}
    >
      {ordered.length === 0 && <li data-testid="project-empty">{kind} · 暂无项目</li>}
      {ordered.map((project) => {
        const action = project.canWrite && entry.canWrite ? '继续创作' : '查看作品'
        return (
          <li key={project.id}>
            <a data-resume-project href={projectHref(entry.workbench, workspaceId, project.id)}>
              <span className={styles.continue}>
                {action}
                <span className={styles.separator}> · </span>
              </span>
              <span className={styles.projectInfo}>
                <strong
                  data-testid="project-item"
                  data-project-id={project.id}
                  data-can-write={String(project.canWrite)}
                >
                  {project.name}
                </strong>
                <small>
                  {kind} · <time dateTime={project.updatedAt}>{project.updatedAt.slice(0, 10)}</time>
                </small>
              </span>
              <ProjectThumbnail workspaceId={workspaceId} kind={entry.workbench} project={project} />
              <span aria-hidden="true">↗</span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
