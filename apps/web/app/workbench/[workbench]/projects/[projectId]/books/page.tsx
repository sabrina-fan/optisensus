import { CyProjectHeader } from '../../../../cy-start/CyProjectHeader.tsx'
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
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { BookStudioWorkspace } from './BookStudioWorkspace.tsx'
import styles from '../../../../cy-start/entry.module.css'

export const metadata: Metadata = {
  title: '图书选稿、对齐与出片 · Optisensus',
  description:
    '导入 PDF 书页生成稿件，按书页选稿、上传配音并逐词对齐字幕，锁定输入快照，选择三套排版之一，确认后渲染可播放成片。',
}

export const dynamic = 'force-dynamic'

export default async function BookStudioPage({ params, searchParams }: ProjectPageProps) {
  const loaded = await loadProjectPage(await params, (await searchParams).workspaceId, 'cy')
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

function BookStudioPageView({ detail, project, navigation }: ProjectPageContext) {
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}>
      <section
        className={styles.entry}
        data-testid="book-studio-page-shell"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <CyProjectHeader detail={detail} project={project} current="books" />
        <BookStudioWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
