import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../lib/api-base.ts'
import { loadWorkbench } from './workbench-session.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../lib/shell-config.ts'
import { loadWorkspaceList } from '../../lib/workbench-access.ts'
import { WorkbenchView } from './WorkbenchView.tsx'

export const metadata: Metadata = {
  title: '工作台 · Optisensus',
  description: '创建项目，继续工作空间中的作品。',
}

export const dynamic = 'force-dynamic'

async function currentSessionCookie(): Promise<string | undefined> {
  return readSessionCookie(await cookies())
}

export default async function WorkbenchPage() {
  const cookie = await currentSessionCookie()
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return <WorkbenchUnavailable message="业务服务配置错误，请稍后重试" />
  const result = await loadWorkbench(baseUrl, cookie)
  if (result.kind === 'redirect') {
    redirect(result.to)
    return null
  }
  if (result.kind === 'unavailable') return <WorkbenchUnavailable message={result.message} />
  const workspacesResult = await loadWorkspaceList(baseUrl, cookie)
  if (workspacesResult.kind === 'redirect') {
    redirect(workspacesResult.to)
    return null
  }
  if (workspacesResult.kind === 'denied') {
    return <WorkbenchUnavailable message="工作空间暂不可用，请稍后重试" />
  }
  if (workspacesResult.kind === 'unavailable') {
    return <WorkbenchUnavailable message={workspacesResult.message} />
  }
  return (
    <WorkbenchView user={result.data.user} entry={result.data.entry} workspaces={workspacesResult.data} />
  )
}

function WorkbenchUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workbench-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="workbench-unavailable"
          eyebrow="创作空间"
          title="工作台暂不可用"
          description={message}
          actions={recoveryActions}
        />
      </div>
    </AppShell>
  )
}

const recoveryActions = [
  { label: '重试', href: '/workbench' },
  { label: '返回登录', href: '/login', testId: 'back-to-login' },
] as const
