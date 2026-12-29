import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { manageableEntries } from '../../../lib/admin-console-model.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { ROLE_LABELS, type WorkbenchEntry, type WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { AdminConsoleView } from './AdminConsoleView.tsx'
import { parseAdminSection } from './admin-sections.ts'

export const metadata: Metadata = {
  title: '管理后台 · Optisensus',
  description: '管理员查看用户、模型、技能、用量与日志，更新工作空间设置并核对审计记录。',
}

export const dynamic = 'force-dynamic'

type SearchParams = {
  workspaceId?: string | string[]
  workbench?: string | string[]
  section?: string | string[]
}

function queryText(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function selectWorkspace(
  managed: readonly WorkspaceEntry[],
  requested: string | undefined,
): WorkspaceEntry | undefined {
  if (requested !== undefined) return managed.find((workspace) => workspace.id === requested)
  return managed[0]
}

function selectEntry(workspace: WorkspaceEntry, requested: string | undefined): WorkbenchEntry | undefined {
  const entries = manageableEntries(workspace)
  if (requested === undefined) return entries[0]
  return entries.find((entry) => entry.workbench === requested)
}

function AdminDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="admin-console-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="admin-console-denied"
          eyebrow="WORKBENCH · 管理后台"
          title="无权访问管理后台"
          description="仅工作台管理员可进入管理后台，其他成员请返回工作台。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function workbenchDeniedActions(workspace: WorkspaceEntry) {
  const managed = manageableEntries(workspace)
  return [
    ...managed.map((item, index) => ({
      label: `进入${item.label}管理`,
      href: `/workbench/admin?workspaceId=${encodeURIComponent(workspace.id)}&workbench=${item.workbench}`,
      tone: index === 0 ? ('primary' as const) : ('secondary' as const),
      testId: `admin-managed-link-${item.workbench}`,
    })),
    { label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' },
  ]
}

function AdminWorkbenchDenied({ workspace, entry }: { workspace: WorkspaceEntry; entry: WorkbenchEntry }) {
  const role = ROLE_LABELS[entry.role ?? 'viewer']
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="admin-workbench-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="admin-workbench-denied"
          eyebrow="WORKBENCH · 管理后台"
          title="当前工作台不可管理"
          description={`你在「${workspace.name}」的「${entry.label}」角色是${role}，不能进入该工作台的管理后台；空间成员与设置请从可管理的工作台进入。`}
          actions={workbenchDeniedActions(workspace)}
        />
      </div>
    </AppShell>
  )
}

function AdminUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="admin-console-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="admin-console-unavailable"
          eyebrow="WORKBENCH · 管理后台"
          title="管理后台暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

type AdminResolution =
  | { kind: 'view'; workspace: WorkspaceEntry; entry: WorkbenchEntry }
  | { kind: 'workbench-denied'; workspace: WorkspaceEntry; entry: WorkbenchEntry }
  | { kind: 'denied' }

function resolveAdminView(data: readonly WorkspaceEntry[], query: SearchParams): AdminResolution {
  const managed = data.filter((workspace) => manageableEntries(workspace).length > 0)
  const requestedWorkspace = queryText(query.workspaceId)
  if (requestedWorkspace !== undefined && !managed.some((workspace) => workspace.id === requestedWorkspace)) {
    return { kind: 'denied' }
  }
  const workspace = selectWorkspace(managed, requestedWorkspace)
  if (!workspace) return { kind: 'denied' }
  const requestedWorkbench = queryText(query.workbench)
  const entry = selectEntry(workspace, requestedWorkbench)
  if (entry) return { kind: 'view', workspace, entry }
  const known =
    requestedWorkbench === undefined
      ? undefined
      : workspace.workbenches.find((item) => item.workbench === requestedWorkbench)
  return known ? { kind: 'workbench-denied', workspace, entry: known } : { kind: 'denied' }
}

export default async function AdminConsolePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return <AdminUnavailable message="业务服务配置错误，请稍后重试" />
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  if (listed.kind === 'denied') return <AdminDenied />
  if (listed.kind === 'unavailable') return <AdminUnavailable message={listed.message} />
  const resolved = resolveAdminView(listed.data, query)
  if (resolved.kind === 'denied') return <AdminDenied />
  if (resolved.kind === 'workbench-denied') {
    return <AdminWorkbenchDenied workspace={resolved.workspace} entry={resolved.entry} />
  }
  const sectionRaw = queryText(query.section)
  const parsedSection = parseAdminSection(sectionRaw)
  return (
    <AdminConsoleView
      key={`${resolved.workspace.id}:${resolved.entry.workbench}:${resolved.entry.role ?? ''}`}
      workspaces={listed.data}
      workspace={resolved.workspace}
      entry={resolved.entry}
      initialSection={parsedSection.id}
      initialSectionExplicit={parsedSection.explicit}
    />
  )
}
