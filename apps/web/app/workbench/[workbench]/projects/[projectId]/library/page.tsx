import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { frameJobsBasePath } from '../../../../../../lib/frame-jobs-model.ts'
import { libraryBasePath } from '../../../../../../lib/library-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { LibraryWorkspace } from './LibraryWorkspace.tsx'

export const metadata: Metadata = {
  title: '本地素材与自动选镜 · Optisensus',
  description: '选择本机文件或文件夹按需上传到项目素材集，比对目录变更并按图书、用途与分类自动选镜。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[]; bookId?: string | string[] }>
}

type LoadedLibraryPage =
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'denied' }
  | {
      kind: 'ready'
      detail: WorkbenchDetail
      project: { id: string; name: string; canWrite: boolean }
      navigation: ReturnType<typeof buildShellNavigation>
      initialBookId: string
    }

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function initialBookIdOf(query: { bookId?: string | string[] | undefined }): string {
  const value = queryString(query.bookId)
  return value !== undefined && /^[0-9a-f]{16}$/u.test(value) ? value : ''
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

type PageQuery = { workspaceId?: string | string[] | undefined; bookId?: string | string[] | undefined }

async function resolveLibraryPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedLibraryPage> {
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
    project: { id: project.id, name: project.name, canWrite: project.canWrite },
    navigation,
    initialBookId: initialBookIdOf(query),
  }
}

export default async function LibraryPage({ params, searchParams }: PageProps) {
  const loaded = await resolveLibraryPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <LibraryDenied />
  if (loaded.kind === 'unavailable') return <LibraryUnavailable message={loaded.message} />
  return (
    <LibraryPageView
      detail={loaded.detail}
      project={loaded.project}
      navigation={loaded.navigation}
      initialBookId={loaded.initialBookId}
    />
  )
}

function LibraryDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="library-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="library-denied"
          eyebrow="CY · 本地素材"
          title="无权访问该素材库"
          description="项目不存在，或当前账号未被授予该 CY 项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function LibraryUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="library-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="library-unavailable"
          eyebrow="CY · 本地素材"
          title="素材库暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function LibraryPageMeta({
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
        <dd data-testid="library-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="library-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="library-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function LibraryPageView({
  detail,
  project,
  navigation,
  initialBookId,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
  initialBookId: string
}) {
  const base = libraryBasePath(detail.workspace.id, project.id)
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}>
      <section
        className="os-card workbench-card detail-card"
        data-testid="library-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">CY · 本地素材与自动选镜</p>
            <h1>本地素材与自动选镜</h1>
            <p className="lede">
              项目「{project.name}
              」：选择本机文件或文件夹按需上传，重新选择时比对变更，并按图书、用途与分类自动选镜。
            </p>
          </div>
          <a
            className="os-button os-button--ghost back-link"
            href={`/workbench/cy?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
            data-testid="back-to-workbench"
          >
            返回工作台
          </a>
        </div>
        <LibraryPageMeta detail={detail} project={project} />
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="library" />
        <LibraryWorkspace
          key={base}
          frameBase={frameJobsBasePath(detail.workspace.id, project.id)}
          base={base}
          canWrite={project.canWrite}
          initialBookId={initialBookId}
        />
      </section>
    </WorkbenchShell>
  )
}
