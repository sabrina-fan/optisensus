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
import { BookStudioWorkspace } from './BookStudioWorkspace.tsx'
import styles from './book-studio.module.css'

export const metadata: Metadata = {
  title: '图书选稿、对齐与出片 · Optisensus',
  description:
    '导入 PDF 书页生成稿件，按书页选稿、上传配音并逐词对齐字幕，锁定输入快照，选择三套排版之一，确认后渲染可播放成片。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type LoadedBookStudioPage =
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

async function resolveBookStudioPage(
  params: { workbench: string; projectId: string },
  query: { workspaceId?: string | string[] },
): Promise<LoadedBookStudioPage> {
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

export default async function BookStudioPage({ params, searchParams }: PageProps) {
  const loaded = await resolveBookStudioPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <BookStudioDenied />
  if (loaded.kind === 'unavailable') return <BookStudioUnavailable message={loaded.message} />
  return <BookStudioPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
}

function BookStudioDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="book-studio-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="book-studio-denied"
          eyebrow="CY · 图书工作室"
          title="无权访问该图书工作室"
          description="图书工作室仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function BookStudioUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="book-studio-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="book-studio-unavailable"
          eyebrow="CY · 图书工作室"
          title="图书工作室暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function BookStudioPageMeta({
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
        <dd data-testid="book-studio-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="book-studio-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="book-studio-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function BookStudioPageView({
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
        data-testid="book-studio-page-shell"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">CY · 图书工作室</p>
            <h1>图书选稿、对齐与出片</h1>
            <p className="lede">
              项目「{project.name}
              」：导入 PDF
              书页生成稿件并按页选稿，上传完整配音完成逐词字幕对齐与输入快照锁定；三套竖屏排版选一并对当前版本确认后，渲染可播放成片与字幕工程。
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
        <BookStudioPageMeta detail={detail} project={project} />
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="books" />
        <BookStudioWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
