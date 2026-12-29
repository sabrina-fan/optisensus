import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { HistoryWorkspace } from './HistoryWorkspace.tsx'
import { DraftPanel } from '../../../../draft/DraftPanel.tsx'
import styles from './history.module.css'

export const metadata: Metadata = {
  title: '版本历史与回收 · Optisensus',
  description:
    '按版本查找历史成片，生成限时预览与下载链接，移入回收区、60 天内恢复并比对原片摘要，保护仍被引用的对象。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type LoadedHistoryPage =
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'denied' }
  | {
      kind: 'ready'
      detail: WorkbenchDetail
      project: { id: string; name: string; canWrite: boolean }
      navigation: ReturnType<typeof buildShellNavigation>
    }

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

async function resolveHistoryPage(
  params: { workbench: string; projectId: string },
  query: { workspaceId?: string | string[] },
): Promise<LoadedHistoryPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') {
    return access
  }
  if (access.data.workbench !== 'cy') return { kind: 'denied' }
  const project = access.data.projects.find((entry) => entry.id === params.projectId)
  if (!project) return { kind: 'denied' }
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') return listed
  const navigation = listed.kind === 'data' ? buildShellNavigation(listed.data) : []
  return {
    kind: 'ready',
    detail: access.data,
    project: { id: project.id, name: project.name, canWrite: project.canWrite },
    navigation,
  }
}

export default async function ProjectHistoryPage({ params, searchParams }: PageProps) {
  const loaded = await resolveHistoryPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <HistoryDenied />
  if (loaded.kind === 'unavailable') return <HistoryUnavailable message={loaded.message} />
  return <HistoryPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
}

function HistoryDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="history-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="history-denied"
          eyebrow="CY · 版本历史与回收"
          title="无权访问版本历史与回收"
          description="该功能仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function HistoryUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="history-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="history-unavailable"
          eyebrow="CY · 版本历史与回收"
          title="版本历史与回收暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function HistoryMeta({
  detail,
  project,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
}) {
  return (
    <dl className="meta">
      <div>
        <dt>工作空间</dt>
        <dd data-testid="history-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="history-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="history-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function HistoryPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}>
      <section
        className={`os-card workbench-card detail-card ${styles.card}`}
        data-testid="project-history-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">CY · {project.name}</p>
            <h1>历史成片</h1>
            <p className="lede">预览、下载或引用已确认的成片。删除后可在 60 天内恢复。</p>
          </div>
          <div className={styles.actions}>
            <a
              className="os-button os-button--ghost back-link"
              href={`/workbench/cy?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="back-to-workbench"
            >
              返回工作台
            </a>
            <a
              className="os-button os-button--ghost"
              href={`/workbench/cy/projects/${encodeURIComponent(project.id)}/edit-approvals?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="history-edit-approvals-link"
            >
              返回截图与样片审批
            </a>
          </div>
        </div>
        <details className={styles.info}>
          <summary>项目与权限 · {permissionLabel(project.canWrite)}</summary>
          <HistoryMeta detail={detail} project={project} />
        </details>
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="history" />
        <HistoryWorkspace
          key={project.id + detail.workspace.id}
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
        <details className={styles.drafts} data-testid="history-drafts-section">
          <summary>离线草稿与恢复</summary>
          <DraftPanel detail={detail} />
        </details>
      </section>
    </WorkbenchShell>
  )
}
