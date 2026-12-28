import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import type { WorkbenchEntry, WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { AdminConsoleView } from './AdminConsoleView.tsx'

export const metadata: Metadata = {
  title: '管理后台 · Optisensus',
  description: '管理员查看用户、模型、技能、用量与日志，更新工作空间设置并核对审计记录。',
}

export const dynamic = 'force-dynamic'

type SearchParams = {
  workspaceId?: string | string[]
  workbench?: string | string[]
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

function selectEntry(
  workspace: WorkspaceEntry,
  requested: string | undefined,
): WorkbenchEntry | undefined | null {
  if (requested === undefined) return workspace.workbenches[0]
  return workspace.workbenches.find((entry) => entry.workbench === requested) ?? null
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
  const managed = listed.data.filter((workspace) =>
    workspace.workbenches.some((entry) => entry.canManageMembers),
  )
  const requestedWorkspace = queryText(query.workspaceId)
  if (requestedWorkspace !== undefined && !managed.some((workspace) => workspace.id === requestedWorkspace)) {
    return <AdminDenied />
  }
  const workspace = selectWorkspace(managed, requestedWorkspace)
  if (!workspace) return <AdminDenied />
  const entry = selectEntry(workspace, queryText(query.workbench))
  if (entry === null) return <AdminDenied />
  return <AdminConsoleView workspaces={listed.data} workspace={workspace} entry={entry} />
}
