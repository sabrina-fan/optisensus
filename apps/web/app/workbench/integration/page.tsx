import styles from './integration.module.css'
import { AppShell, StateView, type StateAction } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { integrationFailure, type IntegrationFailure } from '../../../lib/integration-failure.ts'
import { IntegrationPanel } from './IntegrationPanel.tsx'
import type { InitialSelection } from './integration-selection.ts'
import { loadIntegrationIdentity, loadIntegrationWorkspaces } from './integration-server.ts'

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

const SELECTION_KEYS = ['workspaceId', 'workbench', 'projectId'] as const

function textParam(value: string | string[] | undefined): string | undefined {
  // 仅省略参数时兼容默认选择，空值与重复参数不能落到其他项目。
  return Array.isArray(value) ? '' : value
}

function buildInitial(query: SearchParams): InitialSelection {
  const initial: InitialSelection = {}
  for (const key of SELECTION_KEYS) {
    const value = textParam(query[key])
    if (value !== undefined) initial[key] = value
  }
  return initial
}

function retryHref(query: SearchParams): string {
  const params = new URLSearchParams()
  for (const key of SELECTION_KEYS) {
    const value = textParam(query[key])
    if (value !== undefined) params.set(key, value)
  }
  const search = params.toString()
  return search ? `/workbench/integration?${search}` : '/workbench/integration'
}

export default async function IntegrationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    return (
      <IntegrationUnavailable
        error={integrationFailure('configuration', '业务服务配置错误，请稍后重试')}
        retryHref={retryHref(query)}
      />
    )
  }
  const identity = await loadIntegrationIdentity(baseUrl, cookie)
  if (identity.kind === 'redirect') {
    redirect(identity.to)
    return null
  }
  if (identity.kind === 'error') {
    return <IntegrationUnavailable error={identity.error} retryHref={retryHref(query)} />
  }
  const listed = await loadIntegrationWorkspaces(baseUrl, cookie)
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  if (listed.kind === 'error') {
    return <IntegrationUnavailable error={listed.error} retryHref={retryHref(query)} />
  }
  return (
    <IntegrationPanel user={identity.user} workspaces={listed.workspaces} initial={buildInitial(query)} />
  )
}

function IntegrationUnavailable({ error, retryHref }: { error: IntegrationFailure; retryHref: string }) {
  const forbidden = error.kind === 'forbidden'
  const actions = [
    { label: '重试', href: retryHref, tone: 'primary', testId: 'integration-retry' },
    { label: '返回工作台', href: '/workbench', testId: 'back-to-workbench' },
  ] satisfies readonly StateAction[]
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="integration-unavailable-shell">
      <div className={styles.unavailable} data-testid="integration-unavailable" data-error-kind={error.kind}>
        <StateView
          kind={forbidden ? 'forbidden' : 'error'}
          eyebrow="INTEGRATION · 联调入口"
          title={forbidden ? '无法访问联调入口' : '联调入口暂不可用'}
          description={error.message}
          actions={actions}
        />
      </div>
    </AppShell>
  )
}
