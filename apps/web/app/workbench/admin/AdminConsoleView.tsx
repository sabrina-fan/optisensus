import type { AdminConsoleTarget } from '../../../lib/admin-console-model.ts'
import { adminNavigationKey, buildAdminShellNavigation } from '../../../lib/shell-navigation.ts'
import {
  isManagerRole,
  ROLE_LABELS,
  type WorkbenchEntry,
  type WorkspaceEntry,
} from '../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import { AdminConsolePanel } from './AdminConsolePanel.tsx'

type Selection = { workspaceId: string; workbench: string | undefined }

function switcherQuery(workspace: WorkspaceEntry, entry: WorkbenchEntry | undefined): string {
  const base = `workspaceId=${encodeURIComponent(workspace.id)}`
  if (!entry) return base
  return `${base}&workbench=${entry.workbench}`
}

function switcherLink(workspace: WorkspaceEntry, entry: WorkbenchEntry | undefined, selected: Selection) {
  const workbench = entry?.workbench
  const active = selected.workspaceId === workspace.id && selected.workbench === workbench
  return (
    <a
      key={`${workspace.id}:${workbench ?? 'workspace'}`}
      className="model-settings-switcher-link"
      href={`/workbench/admin?${switcherQuery(workspace, entry)}`}
      data-testid="admin-workbench-link"
      data-workspace-id={workspace.id}
      data-workbench={workbench ?? ''}
      aria-current={active ? 'page' : undefined}
    >
      {workspace.name} · {entry ? entry.label : '仅空间设置'}
      <small>{entry ? entry.workbench : 'workspace'}</small>
    </a>
  )
}

function linksFor(workspace: WorkspaceEntry, selected: Selection) {
  if (workspace.workbenches.length === 0) return [switcherLink(workspace, undefined, selected)]
  return workspace.workbenches.map((entry) => switcherLink(workspace, entry, selected))
}

function AdminSwitcher({
  workspaces,
  selected,
}: {
  workspaces: readonly WorkspaceEntry[]
  selected: Selection
}) {
  const managed = workspaces.filter((workspace) => isManagerRole(workspace.role))
  if (managed.length === 0) return null
  return (
    <nav className="model-settings-switcher" data-testid="admin-workbench-switcher" aria-label="选择管理范围">
      <span className="model-settings-switcher-label">切换管理空间 / 工作台</span>
      <div className="model-settings-switcher-links">
        {managed.flatMap((workspace) => linksFor(workspace, selected))}
      </div>
    </nav>
  )
}

function AdminMeta({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry | undefined }) {
  return (
    <dl className="meta">
      <div>
        <dt>工作空间</dt>
        <dd data-testid="admin-workspace">{workspace.name}</dd>
      </div>
      <div>
        <dt>成员角色</dt>
        <dd data-testid="admin-role" data-role={workspace.role}>
          {workspace.role && ROLE_LABELS[workspace.role]}
        </dd>
      </div>
      <div>
        <dt>当前工作台</dt>
        <dd>
          <code data-testid="admin-workbench">{entry?.workbench ?? '—'}</code>
        </dd>
      </div>
      <div>
        <dt>管理权限</dt>
        <dd data-testid="admin-permission" data-can-manage="true">
          所有者 / 管理员可查看与更新设置
        </dd>
      </div>
    </dl>
  )
}

function AdminHeaderActions({
  workspace,
  entry,
}: {
  workspace: WorkspaceEntry
  entry: WorkbenchEntry | undefined
}) {
  const backHref = entry
    ? `/workbench/${entry.workbench}?workspaceId=${encodeURIComponent(workspace.id)}`
    : '/workbench'
  const modelsHref = entry
    ? `/workbench/settings/models?workspaceId=${encodeURIComponent(workspace.id)}&workbench=${entry.workbench}`
    : undefined
  return (
    <div className="detail-header-actions">
      {modelsHref ? (
        <a className="os-button os-button--ghost" href={modelsHref} data-testid="admin-model-settings-link">
          模型配置页
        </a>
      ) : null}
      <a className="os-button os-button--ghost" href={backHref} data-testid="admin-back-workbench">
        返回工作台
      </a>
      <a className="os-button os-button--ghost" href="/workbench" data-testid="admin-back-overview">
        返回总览
      </a>
    </div>
  )
}

export function AdminConsoleView({
  workspaces,
  workspace,
  entry,
}: {
  workspaces: readonly WorkspaceEntry[]
  workspace: WorkspaceEntry
  entry: WorkbenchEntry | undefined
}) {
  if (!workspace.role) return null
  const target: AdminConsoleTarget = {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    role: workspace.role,
    ...(entry ? { workbench: entry.workbench, workbenchLabel: entry.label } : {}),
  }
  return (
    <WorkbenchShell
      navigation={buildAdminShellNavigation(workspaces)}
      activeKey={adminNavigationKey(workspace.id)}
    >
      <section
        className="os-card workbench-card detail-card"
        data-testid="admin-console-page"
        data-workspace-id={workspace.id}
        data-role={workspace.role}
        data-workbench={entry?.workbench ?? ''}
      >
        <div className="head">
          <div>
            <p className="eyebrow">WORKBENCH · 管理后台</p>
            <h1>管理后台</h1>
            <p className="lede">
              所有者与管理员在此查看用户、模型、技能、用量与日志，并更新工作空间设置；所有变更写入审计。
            </p>
          </div>
          <AdminHeaderActions workspace={workspace} entry={entry} />
        </div>
        <AdminMeta workspace={workspace} entry={entry} />
        <AdminSwitcher
          workspaces={workspaces}
          selected={{ workspaceId: workspace.id, workbench: entry?.workbench }}
        />
        <AdminConsolePanel target={target} />
      </section>
    </WorkbenchShell>
  )
}
