import { AppShell, StateView } from '@optisensus/ui'
import { createHash } from 'node:crypto'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { loadWorkbenchContext } from '../../../lib/workbench-access.ts'
import { permissionLabel, roleLabel, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { BundleShelf } from '../bundles/BundleShelf.tsx'
import { CyStart } from '../cy-start/CyStart.tsx'
import { JmStart } from '../jm-start/JmStart.tsx'
import jm from '../jm-start/start.module.css'
import { IcStart } from '../ic-start/IcStart.tsx'
import { loadWorkbench } from '../workbench-session.ts'
import { workbenchNames } from '../project-links.ts'
import { WorkbenchAccessGuard } from './WorkbenchAccessGuard.tsx'
import { StudioProjects } from './StudioProjects.tsx'
import { StudioEntries } from './StudioEntries.tsx'
import layout from './studio-detail.module.css'

export const metadata: Metadata = {
  title: '工作台详情 · Optisensus',
  description: '按工作台逐台授权与开通范围展示指定工作台及所属项目。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string }>
  searchParams: Promise<{ workspaceId?: string | string[]; projectId?: string | string[] }>
}

function queryId(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined
  return typeof value === 'string' ? value : ''
}

export default async function WorkbenchDetailPage({ params, searchParams }: PageProps) {
  const { workbench } = await params
  const query = await searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  const workspaceId = queryId(query.workspaceId)
  const projectId = queryId(query.projectId)
  const unavailable = (message: string) => (
    <DetailUnavailable message={message} workspaceId={workspaceId} projectId={projectId} />
  )
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return unavailable('业务服务配置错误，请稍后重试')
  const result = await loadStudio(baseUrl, cookie, workbench, workspaceId)
  if (result.kind === 'redirect') redirect(result.to)
  if (result.kind === 'unavailable') return unavailable(result.message)
  if (result.kind === 'denied') return <WorkbenchDenied />
  return (
    <WorkbenchDetailView
      scope={result.scope}
      actor={result.actor}
      projectId={projectId}
      detail={result.data}
      navigation={buildShellNavigation(result.workspaces)}
    />
  )
}

async function loadStudio(
  baseUrl: string,
  cookie: string,
  workbench: string,
  workspaceId: string | undefined,
) {
  const context = await loadWorkbenchContext(baseUrl, cookie, workbench, workspaceId)
  if (context.kind !== 'data') return context
  const detail = context.data
  const session = await loadWorkbench(baseUrl, cookie)
  if (session.kind !== 'data') return session
  const actor = createHash('sha256').update(session.data.user.id).digest('hex')
  const scope = JSON.stringify([
    actor,
    detail.workspace.id,
    detail.workbench,
    detail.entitlementId,
    detail.role,
    detail.canWrite,
    detail.canConfigure,
    detail.canManageMembers,
    detail.projects
      .map((project) => [project.id, project.canWrite] as const)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  ])
  return { ...context, actor, scope }
}

const backToOverview = [
  { label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' },
] as const

function retryActions(workspaceId: string | undefined, projectId: string | undefined) {
  const query = new URLSearchParams()
  if (workspaceId !== undefined) query.set('workspaceId', workspaceId)
  if (projectId !== undefined) query.set('projectId', projectId)
  return [{ label: '重试', href: '?' + query.toString(), tone: 'primary' }, ...backToOverview] as const
}

function WorkbenchDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workbench-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="workbench-denied"
          eyebrow="WORKBENCH · 访问受限"
          title="无权访问该工作台"
          description="工作台不存在，或当前账号未被授予访问权限。"
          actions={backToOverview}
        />
      </div>
    </AppShell>
  )
}

function DetailUnavailable({
  message,
  workspaceId,
  projectId,
}: {
  message: string
  workspaceId: string | undefined
  projectId: string | undefined
}) {
  return (
    <AppShell
      brand={PUBLIC_BRAND}
      offlineCopy={SHELL_OFFLINE_COPY}
      testId="workbench-detail-unavailable-shell"
    >
      <div className="state-page">
        <StateView
          kind="error"
          testId="workbench-detail-unavailable"
          eyebrow="WORKBENCH · 工作台详情"
          title="工作台暂不可用"
          description={message}
          actions={retryActions(workspaceId, projectId)}
        />
      </div>
    </AppShell>
  )
}

function recentFirst(detail: WorkbenchDetail) {
  return {
    ...detail,
    projects: [...detail.projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  }
}

function DetailHeader({ detail, compact }: { detail: WorkbenchDetail; compact: boolean }) {
  return (
    <header className={layout.heading}>
      <div>
        <div className={layout.context}>
          {compact && <strong data-testid="detail-workbench">{workbenchNames[detail.workbench]}</strong>}
          <span data-testid="detail-workspace-name">{detail.workspace.name}</span>
          <span data-testid="detail-permission" data-can-write={String(detail.canWrite)}>
            {permissionLabel(detail.canWrite)}
          </span>
        </div>
        {!compact && <h1 data-testid="detail-workbench">{workbenchNames[detail.workbench]}</h1>}
      </div>
      <a href="/workbench" data-testid="back-to-overview">
        返回总览
      </a>
    </header>
  )
}

function Settings({ detail }: { detail: WorkbenchDetail }) {
  const query = encodeURIComponent(detail.workspace.id)
  return (
    <details className={layout.disclosure}>
      <summary>工作空间与设置</summary>
      <div className={layout.settings}>
        <span data-testid="detail-workbench-label">{detail.label}</span>
        <span data-testid="detail-role" data-role={detail.role}>
          {roleLabel(detail)}
        </span>
        <a
          href={`/workbench/settings/models?workspaceId=${query}&workbench=${detail.workbench}`}
          data-testid="detail-model-settings-link"
        >
          模型配置
        </a>
        {detail.canManageMembers && (
          <a href={'/admin/roles?space=' + query + '&only=' + detail.workbench}>成员管理</a>
        )}
      </div>
    </details>
  )
}

function jmSelection(detail: WorkbenchDetail, projectId: string | undefined) {
  if (detail.workbench !== 'jm') return {}
  const selected =
    projectId === undefined ? detail.projects[0] : detail.projects.find((project) => project.id === projectId)
  return { selected, unavailable: projectId !== undefined && !selected, managementId: 'jm-projects' }
}

function WorkbenchDetailView({
  scope,
  actor,
  projectId,
  detail,
  navigation,
}: {
  detail: WorkbenchDetail
  scope: string
  actor: string
  projectId: string | undefined
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const ordered = recentFirst(detail)
  const { selected, unavailable, managementId } = jmSelection(ordered, projectId)
  return (
    <WorkbenchAccessGuard
      key={scope}
      actor={actor}
      detail={ordered}
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className={selected ? undefined : layout.studio}
        data-testid="workbench-detail"
        data-workspace-id={detail.workspace.id}
        data-workbench={detail.workbench}
        data-role={detail.role}
      >
        <StudioEntries>
          {selected && <JmStart detail={ordered} project={selected} />}
          <div className={selected ? jm.management : undefined} id={managementId}>
            <DetailHeader detail={detail} compact={!!selected} />
            {unavailable && <p role="status">该项目不可用，请从项目列表重新选择。</p>}
            {detail.workbench === 'ic' && <IcStart detail={detail} />}
            {detail.workbench === 'cy' && <CyStart detail={ordered} />}
            <StudioProjects detail={ordered} showCreate={!selected} />
            <Settings detail={detail} />
          </div>
        </StudioEntries>
        <BundleShelf detail={detail} />
      </section>
    </WorkbenchAccessGuard>
  )
}
