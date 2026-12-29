import layout from '../library/copy-layout.module.css'
import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation.js'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import {
  loadProjectPage,
  type ProjectPageContext,
  type ProjectPageProps,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { ManuscriptWorkspace } from './ManuscriptWorkspace.tsx'

export const metadata: Metadata = {
  title: '原稿校对与定时插图 · Optisensus',
  description:
    '优先在浏览器解析 DOCX 正文，兼容 TXT 与 MD；自动匹配识别字幕并允许人工修订，核对段落顺序与中文标点，按帧安排定时插图并版本化保存。',
}

export const dynamic = 'force-dynamic'

export default async function ManuscriptPage({ params, searchParams }: ProjectPageProps) {
  const loaded = await loadProjectPage(await params, (await searchParams).workspaceId, 'cy')
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <ManuscriptDenied />
  if (loaded.kind === 'unavailable') return <ManuscriptUnavailable message={loaded.message} />
  return <ManuscriptPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
}

function ManuscriptDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="manuscript-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="manuscript-denied"
          eyebrow="CY · 原稿校对"
          title="无权访问该原稿校对"
          description="原稿校对仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ManuscriptUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="manuscript-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="manuscript-unavailable"
          eyebrow="CY · 原稿校对"
          title="原稿校对暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ManuscriptPageMeta({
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
        <dd data-testid="manuscript-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="manuscript-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="manuscript-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function ManuscriptPageView({ detail, project, navigation }: ProjectPageContext) {
  return (
    <WorkbenchShell
      mainClassName={layout.main}
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}
    >
      <section
        className={`os-card workbench-card detail-card ${layout.shell}`}
        data-testid="manuscript-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <header className={layout.heading}>
          <h1>原稿校对</h1>
          <a
            className="os-button os-button--ghost back-link"
            href={`/workbench/cy?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
            data-testid="back-to-workbench"
          >
            返回工作台
          </a>
        </header>
        <ManuscriptPageMeta detail={detail} project={project} />
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="manuscript" />
        <ManuscriptWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
