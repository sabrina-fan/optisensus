import styles from './integration.module.css'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { IntegrationPanel, type InitialSelection } from './IntegrationPanel.tsx'

export const metadata: Metadata = {
  title: '联调入口 · Optisensus',
  description: '在本机合成环境完成样片读取、合成任务、模拟供应商与账本结算的联调入口。',
}

export const dynamic = 'force-dynamic'

type SearchParams = {
  workspaceId?: string | string[]
  workbench?: string | string[]
  projectId?: string | string[]
}

type PageUser = { id: string; name: string; email: string }

type IdentityLoad =
  | { kind: 'data'; user: PageUser }
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }

function parseUser(value: unknown): PageUser | undefined {
  const user = asRecord(value)
  if (!user || typeof user.id !== 'string' || typeof user.name !== 'string') return undefined
  if (typeof user.email !== 'string') return undefined
  return { id: user.id, name: user.name, email: user.email }
}

async function loadIdentity(baseUrl: string, cookie: string): Promise<IdentityLoad> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}/v1/workbench`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    return { kind: 'unavailable', message: '业务服务暂不可用，请稍后重试' }
  }
  const payload = await response.json().catch(() => undefined)
  if (response.status === 401) return { kind: 'redirect', to: '/login' }
  const body = asRecord(payload)
  if (response.status === 403 && body?.code === 'PASSWORD_CHANGE_REQUIRED') {
    return { kind: 'redirect', to: '/change-password' }
  }
  const user = response.status === 200 && body?.status === 'ok' ? parseUser(body.user) : undefined
  return user ? { kind: 'data', user } : { kind: 'unavailable', message: '联调入口暂时无法进入，请稍后重试' }
}

function textParam(value: string | string[] | undefined): string | undefined {
  // 仅省略参数时兼容默认选择，空值与重复参数不能落到其他项目。
  return Array.isArray(value) ? '' : value
}

function buildInitial(query: SearchParams): InitialSelection {
  const workspaceId = textParam(query.workspaceId)
  const workbench = textParam(query.workbench)
  const projectId = textParam(query.projectId)
  return {
    ...(workspaceId === undefined ? {} : { workspaceId }),
    ...(workbench === undefined ? {} : { workbench }),
    ...(projectId === undefined ? {} : { projectId }),
  }
}

export default async function IntegrationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return <IntegrationUnavailable message="业务服务配置错误，请稍后重试" />
  const identity = await loadIdentity(baseUrl, cookie)
  if (identity.kind === 'redirect') {
    redirect(identity.to)
    return null
  }
  if (identity.kind === 'unavailable') return <IntegrationUnavailable message={identity.message} />
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  if (listed.kind === 'denied') return <IntegrationUnavailable message="工作空间暂不可用，请稍后重试" />
  if (listed.kind === 'unavailable') return <IntegrationUnavailable message={listed.message} />
  return <IntegrationPanel user={identity.user} workspaces={listed.data} initial={buildInitial(query)} />
}

function IntegrationUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="integration-unavailable-shell">
      <div className={styles.unavailable}>
        <StateView
          kind="error"
          testId="integration-unavailable"
          eyebrow="INTEGRATION · 联调入口"
          title="联调入口暂不可用"
          description={message}
          actions={[{ label: '返回工作台', href: '/workbench', testId: 'back-to-workbench' }]}
        />
      </div>
    </AppShell>
  )
}
