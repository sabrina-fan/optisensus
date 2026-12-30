'use client'

import { StateView } from '@optisensus/ui'

import { buildShellNavigation, overviewNavigationKey } from '../../lib/shell-navigation.ts'
import type { WorkspaceEntry } from '../../lib/workbench-model.ts'
import { WorkbenchShell } from './WorkbenchShell.tsx'

import { ConnectionDiagnostics } from './ConnectionDiagnostics.tsx'
import { StudioTools, studioPermission } from './StudioTools.tsx'
import { RecentWorks } from './RecentWorks.tsx'
import { orderedWorkbenches } from '../../lib/workbench-names.ts'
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

  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={overviewNavigationKey()}
      user={{ name: user.name, email: user.email }}
    >
      <section ref={projectList} className={styles.home} data-testid="workbench-page">
        <header className={styles.heading}>
          <h1>创作空间</h1>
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
        <WorkspaceDirectory key={user.id} workspaces={workspaces} platformAdmin={user.platformAdmin} />
        <footer className={styles.heading}>
          <span data-testid="workbench-user">
            {user.name} · {user.email}
          </span>
          {user.platformAdmin && <ConnectionDiagnostics entry={entry} />}
        </footer>
      </section>
    </WorkbenchShell>
  )
}

function WorkspaceDirectory({
  workspaces,
  platformAdmin,
}: {
  workspaces: WorkspaceEntry[]
  platformAdmin: boolean
}) {
  return (
    <section aria-label="我的工作空间" data-testid="workspace-list">
      {workspaces.length === 0 ? (
        <StateView
          kind="empty"
          compact
          headingLevel={2}
          testId="workspace-empty"
          title="尚未加入任何工作空间"
          description={
            platformAdmin
              ? '可在「平台权限管理」中管理空间和成员。使用连接诊断无需加入空间。'
              : '请联系平台管理员分配工作台权限。'
          }
          className="workspace-empty-state"
        />
      ) : (
        <div className={styles.spaces}>
          {workspaces.length > 1 && (
            <nav aria-label="定位工作空间" className={styles.directory}>
              <span data-testid="workspace-count">{workspaces.length} 个空间</span>
              {workspaces.map(({ id, name }) => (
                <a key={id} href={'#space-' + encodeURIComponent(id)}>
                  {name}
                </a>
              ))}
            </nav>
          )}
          {workspaces.map((workspace) => (
            <WorkspaceSection key={workspace.id} workspace={workspace} />
          ))}
        </div>
      )}
    </section>
  )
}

function WorkspaceSection({ workspace }: { workspace: WorkspaceEntry }) {
  const entries = orderedWorkbenches(workspace.workbenches)
  const first = entries[0]
  const common =
    first &&
    entries.length > 1 &&
    entries.every((entry) => studioPermission(entry) === studioPermission(first))
      ? studioPermission(first)
      : undefined
  return (
    <article data-testid="workspace-item" data-workspace-id={workspace.id}>
      <header className={styles.spaceHead}>
        <h2 id={'space-' + workspace.id} tabIndex={-1} data-testid="workspace-name">
          {workspace.name}
        </h2>
        <span className={common ? styles.hidden : undefined} data-testid="workspace-role">
          逐台授权
        </span>
        {common && <span>{common}</span>}
        {workspace.workbenches.some((item) => item.canManageMembers) ? (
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
          <div className={styles.grid} data-common-permission={common ? true : undefined}>
            {entries.map((entry) => (
              <StudioTools key={entry.workbench} workspace={workspace} entry={entry} />
            ))}
          </div>
          <RecentWorks workspaceId={workspace.id} entries={entries} />
        </>
      )}
    </article>
  )
}
