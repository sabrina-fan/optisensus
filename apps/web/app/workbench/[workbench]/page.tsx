import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { permissionLabel, roleLabel, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { BundleShelf } from '../bundles/BundleShelf.tsx'
import { CyStart } from '../cy-start/CyStart.tsx'
import { JmStart } from '../jm-start/JmStart.tsx'
import jm from '../jm-start/start.module.css'
import { IcStart } from '../ic-start/IcStart.tsx'
import { loadWorkbench } from '../workbench-session.ts'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import { workbenchNames } from '../project-links.ts'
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
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return <DetailUnavailable message="业务服务配置错误，请稍后重试" />
  const result = await loadWorkbenchAccess(baseUrl, cookie, workbench, queryId(query.workspaceId))
  if (result.kind === 'redirect') {
    redirect(result.to)
    return null
  }
  if (result.kind === 'unavailable') return <DetailUnavailable message={result.message} />
  if (result.kind === 'denied') return <WorkbenchDenied />
  return renderStudio(baseUrl, cookie, result.data, queryId(query.projectId))
}

async function renderStudio(
  baseUrl: string,
  cookie: string,
  detail: WorkbenchDetail,
  projectId: string | undefined,
) {
  const [listed, session] = await Promise.all([
    loadWorkspaceList(baseUrl, cookie),
    detail.workbench !== 'cy' ? loadWorkbench(baseUrl, cookie) : undefined,
  ])
  if (session?.kind === 'redirect') redirect(session.to)
  if (session?.kind === 'unavailable') return <DetailUnavailable message={session.message} />
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  const navigation = buildShellNavigation(listed.kind === 'data' ? listed.data : [])
  const scope = JSON.stringify([session?.data.user.id, detail.workspace.id, detail.workbench])
  return <WorkbenchDetailView scope={scope} projectId={projectId} detail={detail} navigation={navigation} />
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
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function DetailUnavailable({ message }: { message: string }) {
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
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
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
  projectId,
  detail,
  navigation,
}: {
  detail: WorkbenchDetail
  scope: string
  projectId: string | undefined
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const ordered = recentFirst(detail)
  const { selected, unavailable, managementId } = jmSelection(ordered, projectId)
  return (
    <WorkbenchShell
      key={scope}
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
    </WorkbenchShell>
  )
}
