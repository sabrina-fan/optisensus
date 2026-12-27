import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { frameJobsBasePath, type FrameVersionKey } from '../../../../../../lib/frame-jobs-model.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { FrameJobsWorkspace } from './FrameJobsWorkspace.tsx'
import { FrameStudioWorkspace } from './FrameStudioWorkspace.tsx'

export const metadata: Metadata = {
  title: '提交、断线查单与幂等恢复 · Optisensus',
  description: 'CY 用户附上当前帧后按业务号恢复进度，断网、重启或连点时找回原单并显示待核对。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{
    workspaceId?: string | string[]
    jobId?: string | string[]
    version?: string | string[]
    studio?: string | string[]
  }>
}

type PageQuery = PageProps['searchParams'] extends Promise<infer T> ? T : never

type FrameProject = { id: string; name: string; version: number; canWrite: boolean }

type LoadedFrameJobsPage =
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'denied' }
  | {
      kind: 'ready'
      detail: WorkbenchDetail
      project: FrameProject
      navigation: ReturnType<typeof buildShellNavigation>
      initialJobId: string
      initialVersion: FrameVersionKey
      studio: boolean
    }

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function initialJobIdOf(query: PageQuery): string {
  const value = queryString(query.jobId)
  return value !== undefined && /^[A-Za-z0-9._:-]{1,128}$/u.test(value) ? value : ''
}

function initialVersionOf(query: PageQuery): FrameVersionKey {
  return queryString(query.version) === 'v2' ? 'v2' : 'v1'
}

async function loadCyAccess(
  baseUrl: string,
  cookie: string,
  workbench: string,
  workspaceId: string | undefined,
) {
  const access = await loadWorkbenchAccess(baseUrl, cookie, workbench, workspaceId)
  if (access.kind !== 'data') return access
  return access.data.workbench === 'cy' ? access : ({ kind: 'denied' } as const)
}

async function resolveFrameJobsPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedFrameJobsPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadCyAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') return access
  const project = access.data.projects.find((entry) => entry.id === params.projectId)
  if (!project) return { kind: 'denied' }
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') return listed
  const navigation = listed.kind === 'data' ? buildShellNavigation(listed.data) : []
  return {
    kind: 'ready',
    detail: access.data,
    project: {
      id: project.id,
      name: project.name,
      version: project.version,
      canWrite: project.canWrite,
    },
    navigation,
    initialJobId: initialJobIdOf(query),
    initialVersion: initialVersionOf(query),
    studio: queryString(query.studio) === '1',
  }
}

export default async function FrameJobsPage({ params, searchParams }: PageProps) {
  const loaded = await resolveFrameJobsPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <FrameJobsDenied />
  if (loaded.kind === 'unavailable') return <FrameJobsUnavailable message={loaded.message} />
  return (
    <FrameJobsPageView
      detail={loaded.detail}
      project={loaded.project}
      navigation={loaded.navigation}
      initialJobId={loaded.initialJobId}
      initialVersion={loaded.initialVersion}
      studio={loaded.studio}
    />
  )
}

function FrameJobsDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="frame-jobs-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="frame-jobs-denied"
          eyebrow="CY · 取帧任务"
          title="无权访问该取帧任务页"
          description="项目不存在，或当前账号未被授予该 CY 项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function FrameJobsUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="frame-jobs-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="frame-jobs-unavailable"
          eyebrow="CY · 取帧任务"
          title="取帧任务页暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function FrameJobsMeta({ detail, project }: { detail: WorkbenchDetail; project: FrameProject }) {
  return (
    <dl className="meta">
      <div>
        <dt>工作空间</dt>
        <dd data-testid="frame-jobs-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="frame-jobs-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>工程修订</dt>
        <dd data-testid="frame-jobs-project-revision" data-revision={project.version}>
          v{project.version}
        </dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="frame-jobs-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function FrameJobsHeader({
  detail,
  project,
  studio,
}: {
  detail: WorkbenchDetail
  project: FrameProject
  studio: boolean
}) {
  const workspace = encodeURIComponent(detail.workspace.id)
  const workbenchHref = `/workbench/cy?workspaceId=${workspace}`
  const pageHref = `/workbench/cy/projects/${encodeURIComponent(project.id)}/frame-jobs?workspaceId=${workspace}`
  const studioHref = `${pageHref}&studio=1`
  return (
    <div className="head">
      <div>
        <p className="eyebrow">
          {studio ? 'CY · Studio · 版本探测、精确取帧与附图' : 'CY · 提交、断线查单与幂等恢复'}
        </p>
        <h1>{studio ? '取帧批注' : '附上当前帧并恢复原单'}</h1>
        <p className="lede">
          {studio
            ? `项目「${project.name}」：选择视频版本，逐帧核对后附图。切换版本会清空当前附图。`
            : `项目「${project.name}」：按业务号提交取帧、核对素材版本与映射、断线后按 Last-Event-ID 补齐事件，连点、断网或重启后找回原单；无法确认时显示待核对，不重复扣费。`}
        </p>
      </div>
      <div className="actionsRow" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {!studio && (
          <a className="os-button os-button--ghost" href={studioHref} data-testid="frame-studio-mode-toggle">
            进入 Frame Studio（精确取帧）
          </a>
        )}
        <a
          className="os-button os-button--ghost back-link"
          href={workbenchHref}
          data-testid="back-to-workbench"
        >
          返回工作台
        </a>
      </div>
    </div>
  )
}

function FrameJobsPageView({
  detail,
  project,
  navigation,
  initialJobId,
  initialVersion,
  studio,
}: {
  detail: WorkbenchDetail
  project: FrameProject
  navigation: ReturnType<typeof buildShellNavigation>
  initialJobId: string
  initialVersion: FrameVersionKey
  studio: boolean
}) {
  const base = frameJobsBasePath(detail.workspace.id, project.id)
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}>
      <section
        className="os-card workbench-card detail-card"
        data-testid="frame-jobs-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-project-revision={project.version}
        data-can-write={String(project.canWrite)}
      >
        <FrameJobsHeader detail={detail} project={project} studio={studio} />
        <FrameJobsMeta detail={detail} project={project} />
        {studio ? (
          <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="frame-jobs" />
        ) : null}
        {studio ? (
          <FrameStudioWorkspace
            base={base}
            workspaceId={detail.workspace.id}
            projectId={project.id}
            projectRevision={project.version}
            canWrite={project.canWrite}
          />
        ) : (
          <FrameJobsWorkspace
            base={base}
            projectId={project.id}
            projectRevision={project.version}
            canWrite={project.canWrite}
            initialJobId={initialJobId}
            initialVersion={initialVersion}
          />
        )}
      </section>
    </WorkbenchShell>
  )
}
