import { ReviewHeader } from './ReviewHeader.tsx'
import entry from '../../../../cy-start/entry.module.css'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import {
  loadProjectPage,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { ReferenceWorkspace } from './ReferenceWorkspace.tsx'
import styles from './reference.module.css'

export const metadata: Metadata = {
  title: '参考片研究 · Optisensus',
  description:
    '指定参考片区间提取关键帧并经统一模型网关生成可编辑、可追溯的风格提案；无参考片时展示多套排版，换片后旧提案不可冒用新来源。',
}

export const dynamic = 'force-dynamic'

export default async function ReferencePage({ params, searchParams }: ProjectPageProps) {
  const query = await searchParams
  const loaded = await loadProjectPage(await params, query.workspaceId, 'cy')
  if (loaded.kind === 'denied') return <ReferenceDenied />
  if (loaded.kind === 'unavailable') return <ReferenceUnavailable message={loaded.message} />
  return <ReferencePageView {...loaded.context} />
}

function ReferenceDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="reference-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="reference-denied"
          eyebrow="CY · 参考片研究"
          title="无权访问参考片研究"
          description="参考片研究仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ReferenceUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="reference-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="reference-unavailable"
          eyebrow="CY · 参考片研究"
          title="参考片研究暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ReferencePageView({ detail, project, navigation, activeKey }: ProjectPageContext) {
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={`${entry.entry} ${styles.card}`}
        data-testid="reference-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <ReviewHeader detail={detail} project={project} current="reference-proposals" />
        <ReferenceWorkspace
          key={project.id}
          detail={detail}
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
