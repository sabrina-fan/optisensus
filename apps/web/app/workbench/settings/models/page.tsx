import { loadWorkbench } from '../../workbench-session.ts'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../lib/shell-navigation.ts'
import {
  loadWorkbenchAccess,
  loadWorkspaceList,
  type WorkbenchDetailResult,
} from '../../../../lib/workbench-access.ts'
import {
  canConfigure,
  permissionLabel,
  roleLabel,
  type WorkbenchDetail,
  type WorkbenchKind,
  type WorkspaceEntry,
} from '../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../WorkbenchShell.tsx'
import { ModelSettingsPanel } from './ModelSettingsPanel.tsx'
import pageStyles from './ModelSettingsPage.module.css'

export const metadata: Metadata = {
  title: '模型配置 · Optisensus',
  description: '按工作空间、工作台和用途管理模型接入、默认值、参数、启停、授权、发布与回退。',
}

export const dynamic = 'force-dynamic'

type SearchParams = {
  workspaceId?: string | string[]
  workbench?: string | string[]
}

type WorkbenchCandidate = { workspaceId: string; workbench: WorkbenchKind }

function queryText(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? '' : value
}

function candidatesOf(workspaces: readonly WorkspaceEntry[]): WorkbenchCandidate[] {
  const candidates: WorkbenchCandidate[] = []
  for (const workspace of workspaces) {
    for (const entry of workspace.workbenches) {
      candidates.push({ workspaceId: workspace.id, workbench: entry.workbench })
    }
  }
  return candidates
}

function resolveTarget(
  workspaces: readonly WorkspaceEntry[],
  workspaceQuery: string | undefined,
  workbenchQuery: string | undefined,
): WorkbenchCandidate | undefined {
  const candidates = candidatesOf(workspaces)
  return candidates.find(
    (candidate) =>
      (workspaceQuery === undefined || candidate.workspaceId === workspaceQuery) &&
      (workbenchQuery === undefined || candidate.workbench === workbenchQuery),
  )
}
function SettingsDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="model-settings-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="model-settings-denied"
          eyebrow="WORKBENCH · 模型配置"
          title="无权访问该工作台"
          description="工作台不存在，或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function SettingsUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="model-settings-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="model-settings-unavailable"
          eyebrow="WORKBENCH · 模型配置"
          title="模型配置暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function MissingTarget({ query }: { query: SearchParams }) {
  return query.workspaceId !== undefined || query.workbench !== undefined ? (
    <SettingsDenied />
  ) : (
    <SettingsEmpty />
  )
}

function SettingsEmpty() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="model-settings-empty-shell">
      <div className="state-page">
        <StateView
          kind="empty"
          testId="model-settings-empty"
          eyebrow="WORKBENCH · 模型配置"
          title="暂无可用工作台"
          description="当前账号还没有被授予任何工作台访问权限，无法配置或选择模型。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function Switcher({
  workspaces,
  selected,
}: {
  workspaces: readonly WorkspaceEntry[]
  selected: WorkbenchCandidate
}) {
  const items = workspaces.flatMap((workspace) =>
    workspace.workbenches.map((entry) => ({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      workbench: entry.workbench,
      label: entry.label,
      canWrite: entry.canWrite,
    })),
  )
  if (items.length === 0) {
    return <p className={pageStyles.switcherEmpty}>当前账号暂无可用工作台。</p>
  }
  return (
    <nav
      className={pageStyles.switcher}
      data-testid="model-settings-workbench-switcher"
      aria-label="选择工作台"
    >
      <span className={pageStyles.switcherLabel}>切换工作台</span>
      <div className={pageStyles.switcherLinks}>
        {items.map((item) => {
          const active = item.workspaceId === selected.workspaceId && item.workbench === selected.workbench
          const href = `/workbench/settings/models?workspaceId=${encodeURIComponent(item.workspaceId)}&workbench=${item.workbench}`
          return (
            <a
              key={`${item.workspaceId}:${item.workbench}`}
              className={pageStyles.switcherLink}
              href={href}
              data-testid="model-settings-workbench-link"
              data-workspace-id={item.workspaceId}
              data-workbench={item.workbench}
              aria-current={active ? 'page' : undefined}
            >
              {item.workspaceName} · {item.label}
              <small>{item.workbench}</small>
            </a>
          )
        })}
      </div>
    </nav>
  )
}

function SettingsMeta({ detail }: { detail: WorkbenchDetail }) {
  const canManage = canConfigure(detail)
  return (
    <dl className={pageStyles.meta}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="model-settings-workspace">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>成员角色</dt>
        <dd data-testid="model-settings-role" data-role={detail.role}>
          {roleLabel(detail)}
        </dd>
      </div>
      <div>
        <dt>工作台</dt>
        <dd>
          <code data-testid="model-settings-workbench">{detail.workbench}</code>
        </dd>
      </div>
      <div>
        <dt>配置权限</dt>
        <dd data-testid="model-settings-permission" data-can-manage={String(canManage)}>
          {canManage
            ? '可维护本台选择与业务参数；共享目录仅平台管理员可改'
            : `仅可选择授权模型（${permissionLabel(detail.canWrite)}）`}
        </dd>
      </div>
    </dl>
  )
}

function WorkbenchSettingsView({
  platformAdmin,
  detail,
  workspaces,
  selected,
}: {
  platformAdmin: boolean
  detail: WorkbenchDetail
  workspaces: readonly WorkspaceEntry[]
  selected: WorkbenchCandidate
}) {
  return (
    <WorkbenchShell
      navigation={buildShellNavigation(workspaces)}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className={`os-card workbench-card detail-card ${pageStyles.page}`}
        data-testid="model-settings-page"
        data-workspace-id={detail.workspace.id}
        data-workbench={detail.workbench}
        data-role={detail.role}
      >
        <div className="head">
          <div>
            <p className="eyebrow">WORKBENCH · 系统设置</p>
            <h1>模型配置</h1>
            <p className="lede">
              查看已授权模型，维护本台默认选择与业务参数。共享目录、凭据与版本发布由平台管理员维护，页面不展示任何密钥。
            </p>
          </div>
          <div className="detail-header-actions">
            {platformAdmin && (
              <a className="os-button os-button--secondary" href="/admin/prices">
                视频估价
              </a>
            )}
            <a
              className="os-button os-button--ghost"
              href={`/workbench/${detail.workbench}?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="model-settings-back"
            >
              返回工作台
            </a>
          </div>
        </div>
        <SettingsMeta detail={detail} />
        <Switcher workspaces={workspaces} selected={selected} />
        <ModelSettingsPanel detail={detail} />
      </section>
    </WorkbenchShell>
  )
}

async function isPlatformAdmin(baseUrl: string, cookie: string) {
  const session = await loadWorkbench(baseUrl, cookie)
  return session.kind === 'data' && session.data.user.platformAdmin
}
export default async function ModelSettingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return <SettingsUnavailable message="业务服务配置错误，请稍后重试" />
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  if (listed.kind === 'denied') return <SettingsDenied />
  if (listed.kind === 'unavailable') return <SettingsUnavailable message={listed.message} />
  const workspaces = listed.data
  const selected = resolveTarget(workspaces, queryText(query.workspaceId), queryText(query.workbench))
  if (!selected) return <MissingTarget query={query} />
  const result: WorkbenchDetailResult = await loadWorkbenchAccess(
    baseUrl,
    cookie,
    selected.workbench,
    selected.workspaceId,
  )
  if (result.kind === 'redirect') {
    redirect(result.to)
    return null
  }
  if (result.kind === 'denied') return <SettingsDenied />
  if (result.kind === 'unavailable') return <SettingsUnavailable message={result.message} />
  return (
    <WorkbenchSettingsView
      platformAdmin={await isPlatformAdmin(baseUrl, cookie)}
      detail={result.data}
      workspaces={workspaces}
      selected={{
        workspaceId: result.data.workspace.id,
        workbench: result.data.workbench,
      }}
    />
  )
}
