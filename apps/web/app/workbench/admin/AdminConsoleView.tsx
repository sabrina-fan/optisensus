'use client'

import { useMemo } from 'react'
import { manageableEntries, type AdminConsoleTarget } from '../../../lib/admin-console-model.ts'
import { adminNavigationKey, buildAdminShellNavigation } from '../../../lib/shell-navigation.ts'
import { ROLE_LABELS, type WorkbenchEntry, type WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import { AdminConsolePanel } from './AdminConsolePanel.tsx'
import adminStyles from './admin-console.module.css'
import { adminSectionHref, type AdminSectionId } from './admin-sections.ts'
import { useAdminSectionController } from './use-admin-section-controller.ts'

function switcherLink(
  workspace: WorkspaceEntry,
  entry: WorkbenchEntry,
  selectedWorkspaceId: string,
  selectedWorkbench: string,
  section: AdminSectionId,
) {
  const active = selectedWorkspaceId === workspace.id && selectedWorkbench === entry.workbench
  return (
    <a
      key={`${workspace.id}:${entry.workbench}`}
      className={adminStyles.switcherLink}
      href={adminSectionHref(workspace.id, entry.workbench, section)}
      data-testid="admin-workbench-link"
      data-workspace-id={workspace.id}
      data-workbench={entry.workbench}
      data-role={entry.role ?? 'admin'}
      aria-current={active ? 'page' : undefined}
    >
      {workspace.name} · {entry.label}
      <small>
        {entry.workbench} · {ROLE_LABELS[entry.role ?? 'admin']}
      </small>
    </a>
  )
}

function linksFor(
  workspace: WorkspaceEntry,
  selectedWorkspaceId: string,
  selectedWorkbench: string,
  section: AdminSectionId,
) {
  return manageableEntries(workspace).map((entry) =>
    switcherLink(workspace, entry, selectedWorkspaceId, selectedWorkbench, section),
  )
}

function AdminSwitcher({
  workspaces,
  selectedWorkspaceId,
  selectedWorkbench,
  section,
}: {
  workspaces: readonly WorkspaceEntry[]
  selectedWorkspaceId: string
  selectedWorkbench: string
  section: AdminSectionId
}) {
  const managed = workspaces.filter((workspace) => manageableEntries(workspace).length > 0)
  if (managed.length === 0) return null
  return (
    <nav
      className={adminStyles.switcher}
      data-testid="admin-workbench-switcher"
      aria-label="选择可管理工作台"
    >
      <span className={adminStyles.switcherLabel}>切换可管理工作台</span>
      <div className={adminStyles.switcherLinks}>
        {managed.flatMap((workspace) => linksFor(workspace, selectedWorkspaceId, selectedWorkbench, section))}
      </div>
    </nav>
  )
}

function AdminMeta({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry }) {
  const role = entry.role ?? 'admin'
  return (
    <dl className={`meta ${adminStyles.meta}`}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="admin-workspace">{workspace.name}</dd>
      </div>
      <div>
        <dt>当前工作台</dt>
        <dd>
          <code data-testid="admin-workbench">{entry.workbench}</code>
        </dd>
      </div>
      <div>
        <dt>工作台角色</dt>
        <dd data-testid="admin-role" data-role={role}>
          {ROLE_LABELS[role]}
        </dd>
      </div>
      <div>
        <dt>空间管理</dt>
        <dd data-testid="admin-space-scope" data-role="admin">
          成员与工作空间设置
        </dd>
      </div>
      <div>
        <dt>工作台管理</dt>
        <dd
          data-testid="admin-permission"
          data-can-manage={String(entry.canManageMembers)}
          data-workbench={entry.workbench}
        >
          {entry.label} · 模型、技能、用量与日志
        </dd>
      </div>
    </dl>
  )
}

function AdminHeaderActions({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry }) {
  const space = encodeURIComponent(workspace.id)
  const backHref = `/workbench/${entry.workbench}?workspaceId=${space}`
  const modelsHref = `/workbench/settings/models?workspaceId=${space}&workbench=${entry.workbench}`
  return (
    <div className="detail-header-actions">
      <a className="os-button os-button--ghost" href={modelsHref} data-testid="admin-model-settings-link">
        模型配置页
      </a>
      <a className="os-button os-button--ghost" href={backHref} data-testid="admin-back-workbench">
        返回工作台
      </a>
      <a className="os-button os-button--ghost" href="/workbench" data-testid="admin-back-overview">
        返回总览
      </a>
    </div>
  )
}

function useAdminConsoleTarget(workspace: WorkspaceEntry, entry: WorkbenchEntry): AdminConsoleTarget {
  return useMemo(
    () => ({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      role: entry.role ?? 'admin',
      workbench: entry.workbench,
      workbenchLabel: entry.label,
    }),
    [entry.label, entry.role, entry.workbench, workspace.id, workspace.name],
  )
}

export function AdminConsoleView({
  workspaces,
  workspace,
  entry,
  initialSection,
  initialSectionExplicit,
}: {
  workspaces: readonly WorkspaceEntry[]
  workspace: WorkspaceEntry
  entry: WorkbenchEntry
  initialSection: AdminSectionId
  initialSectionExplicit: boolean
}) {
  const role = entry.role ?? 'admin'
  const section = useAdminSectionController({ initialSection, initialExplicit: initialSectionExplicit })
  const target = useAdminConsoleTarget(workspace, entry)
  return (
    <WorkbenchShell
      navigation={buildAdminShellNavigation(workspaces)}
      activeKey={adminNavigationKey(workspace.id)}
    >
      <section
        className={`os-card workbench-card detail-card ${adminStyles.consolePage}`}
        data-testid="admin-console-page"
        data-workspace-id={workspace.id}
        data-role={role}
        data-workbench={entry.workbench}
      >
        <div className="head">
          <div>
            <p className="eyebrow">WORKBENCH · 管理后台</p>
            <h1>管理后台</h1>
            <p className="lede">管理空间成员与设置，查看当前工作台的模型、技能、用量与日志。</p>
          </div>
          <AdminHeaderActions workspace={workspace} entry={entry} />
        </div>
        <AdminMeta workspace={workspace} entry={entry} />
        <AdminSwitcher
          workspaces={workspaces}
          selectedWorkspaceId={workspace.id}
          selectedWorkbench={entry.workbench}
          section={section.active}
        />
        <AdminConsolePanel
          target={target}
          active={section.active}
          visited={section.visited}
          tokens={section.tokens}
          notice={section.notice}
          focusRequest={section.focusRequest}
          onSelect={section.selectSection}
          onRefresh={section.refreshActive}
          onSaved={section.handleSaved}
        />
      </section>
    </WorkbenchShell>
  )
}
