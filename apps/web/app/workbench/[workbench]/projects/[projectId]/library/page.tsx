import layout from './copy-layout.module.css'
import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { frameJobsBasePath } from '../../../../../../lib/frame-jobs-model.ts'
import { libraryBasePath } from '../../../../../../lib/library-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import {
  loadProjectPage,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { LibraryWorkspace } from './LibraryWorkspace.tsx'

export const metadata: Metadata = {
  title: '本地素材与自动选镜 · Optisensus',
  description: '选择本机文件或文件夹按需上传到项目素材集，比对目录变更并按图书、用途与分类自动选镜。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: ProjectPageProps['params']
  searchParams: Promise<{ workspaceId?: string | string[]; bookId?: string | string[] }>
}

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function initialBookIdOf(query: { bookId?: string | string[] | undefined }): string {
  const value = queryString(query.bookId)
  return value !== undefined && /^[0-9a-f]{16}$/u.test(value) ? value : ''
}

export default async function LibraryPage({ params, searchParams }: PageProps) {
  const query = await searchParams
  const loaded = await loadProjectPage(await params, query.workspaceId, 'cy')
  if (loaded.kind === 'denied') return <LibraryDenied />
  if (loaded.kind === 'unavailable') return <LibraryUnavailable message={loaded.message} />
  return <LibraryPageView {...loaded.context} initialBookId={initialBookIdOf(query)} />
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
    <dl className={layout.context}>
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
  activeKey,
  initialBookId,
}: ProjectPageContext & {
  initialBookId: string
}) {
  const base = libraryBasePath(detail.workspace.id, project.id)
  return (
    <WorkbenchShell mainClassName={layout.main} navigation={navigation} activeKey={activeKey}>
      <section
        className={`os-card workbench-card detail-card ${layout.shell}`}
        data-testid="library-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <header className={layout.heading}>
          <h1>素材库</h1>
          <a
            className="os-button os-button--ghost back-link"
            href={`/workbench/cy?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
            data-testid="back-to-workbench"
          >
            返回工作台
          </a>
        </header>
        <LibraryPageMeta detail={detail} project={project} />
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="library" />
        <LibraryWorkspace
          workspaceId={detail.workspace.id}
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
