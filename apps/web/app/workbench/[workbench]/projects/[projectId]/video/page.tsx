import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, roleLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { VideoWorkspace } from './VideoWorkspace.tsx'

export const metadata: Metadata = {
  title: 'AI 视频创作 · Optisensus',
  description: '按授权视频模型能力提交提示词与参考输入，归档版本化视频资产并支持播放、下载、查单与失败恢复。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type PageQuery = { workspaceId?: string | string[] | undefined }

type LoadedVideoPage =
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

async function loadVideoAccess(
  baseUrl: string,
  cookie: string,
  workbench: string,
  workspaceId: string | undefined,
) {
  const access = await loadWorkbenchAccess(baseUrl, cookie, workbench, workspaceId)
  if (access.kind !== 'data') return access
  return ['ic', 'cy'].includes(access.data.workbench) && access.data.workbench === workbench
    ? access
    : ({ kind: 'denied' } as const)
}

async function resolveVideoPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedVideoPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadVideoAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') return access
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

export default async function VideoPage({ params, searchParams }: PageProps) {
  const loaded = await resolveVideoPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <VideoDenied />
  if (loaded.kind === 'unavailable') return <VideoUnavailable message={loaded.message} />
  return <VideoPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
}

function VideoDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="video-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="video-denied"
          eyebrow="项目视频创作"
          title="无权访问该项目的 AI 视频创作"
          description="项目不存在，或当前账号未被授予该项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function VideoUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="video-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="video-unavailable"
          eyebrow="项目视频创作"
          title="AI 视频创作暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function VideoPageMeta({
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
        <dd data-testid="video-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="video-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>成员角色</dt>
        <dd data-testid="video-role" data-role={detail.role}>
          {roleLabel(detail)}
        </dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="video-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function VideoPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const query = encodeURIComponent(detail.workspace.id)
  const wb = detail.workbench === 'cy' ? 'cy' : 'ic'
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, wb)}>
      <section
        className="os-card workbench-card detail-card"
        data-testid="video-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={wb}
        data-role={detail.role}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">项目视频创作</p>
            <h1>AI 视频创作</h1>
            <p className="lede">
              项目「{project.name}
              」：按授权视频模型能力提交提示词、比例、声音与参考输入，回片归档为版本化视频资产。
            </p>
          </div>
          <VideoNavigation wb={wb} query={query} project={project} />
        </div>
        <VideoPageMeta detail={detail} project={project} />
        <VideoWorkspace
          workbench={wb}
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}

function VideoNavigation({ wb, query, project }: { wb: string; query: string; project: { id: string } }) {
  return (
    <div className="detail-header-actions">
      {wb === 'ic' && (
        <a
          className="os-button os-button--ghost"
          href={`/workbench/${wb}/projects/${project.id}/workflows?workspaceId=${query}`}
          data-testid="video-workflow-link"
        >
          创作工作流
        </a>
      )}
      <a
        className="os-button os-button--ghost back-link"
        href={`/workbench/${wb}?workspaceId=${query}`}
        data-testid="back-to-workbench"
      >
        返回工作台
      </a>
    </div>
  )
}
