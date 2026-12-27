import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../lib/api-base.ts'
import { asRecord } from '../../lib/identity-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../lib/shell-config.ts'
import { loadWorkspaceList } from '../../lib/workbench-access.ts'
import { WorkbenchView } from './WorkbenchView.tsx'

export const metadata: Metadata = {
  title: '工作台 · Optisensus',
  description: '创建项目，继续工作空间中的作品。',
}

export const dynamic = 'force-dynamic'

type WorkbenchData = {
  user: { id: string; name: string; email: string; platformAdmin: boolean }
  entry: { id: string; protected: boolean }
}

type LoadResult =
  | { kind: 'data'; data: WorkbenchData }
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }

function parseUser(value: unknown): WorkbenchData['user'] | undefined {
  const user = asRecord(value)
  if (typeof user?.id !== 'string') return undefined
  if (typeof user.name !== 'string' || typeof user.email !== 'string') return undefined
  return { id: user.id, name: user.name, email: user.email, platformAdmin: user.role === 'platform_admin' }
}

function parseEntry(value: unknown): WorkbenchData['entry'] | undefined {
  const entry = asRecord(value)
  if (typeof entry?.id !== 'string' || entry.protected !== true) return undefined
  return { id: entry.id, protected: true }
}

function parseWorkbench(payload: unknown): WorkbenchData | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  const user = parseUser(body.user)
  const entry = parseEntry(body.entry)
  return user && entry ? { user, entry } : undefined
}

async function currentSessionCookie(): Promise<string | undefined> {
  return readSessionCookie(await cookies())
}

async function loadWorkbench(baseUrl: string, cookie: string): Promise<LoadResult> {
  let status = 0
  let payload: unknown
  try {
    const response = await fetch(`${baseUrl}/v1/workbench`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    status = response.status
    payload = await response.json().catch(() => undefined)
  } catch {
    return { kind: 'unavailable', message: '业务服务暂不可用，请稍后重试' }
  }
  if (status === 401) return { kind: 'redirect', to: '/login' }
  if (status === 403 && asRecord(payload)?.code === 'PASSWORD_CHANGE_REQUIRED') {
    return { kind: 'redirect', to: '/change-password' }
  }
  const data = status === 200 ? parseWorkbench(payload) : undefined
  return data ? { kind: 'data', data } : { kind: 'unavailable', message: '工作台暂时无法进入，请稍后重试' }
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
