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
import { AnimationWorkspace } from './AnimationWorkspace.tsx'
import styles from '../../../../cy-start/entry.module.css'

export const metadata: Metadata = {
  title: '代码动画 · Optisensus',
  description:
    '沿用声明式动画配方与授权白名单，冻结参数快照后生成预览与正式渲染，核对时间轴、效果与版本；改模板不改变旧结果。',
}

export const dynamic = 'force-dynamic'

export default async function AnimationPage({ params, searchParams }: ProjectPageProps) {
  const loaded = await loadProjectPage(await params, (await searchParams).workspaceId, 'cy')
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <AnimationDenied />
  if (loaded.kind === 'unavailable') return <AnimationUnavailable message={loaded.message} />
  return <AnimationPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
}

function AnimationDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="animation-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="animation-denied"
          eyebrow="CY · 代码动画"
          title="无权访问该代码动画"
          description="代码动画仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function AnimationUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="animation-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="animation-unavailable"
          eyebrow="CY · 代码动画"
          title="代码动画暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function AnimationPageView({ detail, project, navigation }: ProjectPageContext) {
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}>
      <section
        className={styles.entry}
        data-testid="animation-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <CyProjectHeader detail={detail} project={project} current="animation" />
        <AnimationWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
