import { ReviewHeader } from '../reference-proposals/ReviewHeader.tsx'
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
import { EditApprovalWorkspace } from './EditApprovalWorkspace.tsx'
import styles from './edit-approval.module.css'

export const metadata: Metadata = {
  title: '截图与样片审批 · Optisensus',
  description:
    '分别确认画面截图与样片，锁定快照并渲染可播放样片与成片，记录审核人、版本、确认与退回原因；换版或撤销后旧确认失效。',
}

export const dynamic = 'force-dynamic'

export default async function EditApprovalsPage({ params, searchParams }: ProjectPageProps) {
  const query = await searchParams
  const loaded = await loadProjectPage(await params, query.workspaceId, 'cy')
  if (loaded.kind === 'denied') return <EditDenied />
  if (loaded.kind === 'unavailable') return <EditUnavailable message={loaded.message} />
  return <EditPageView {...loaded.context} />
}

function EditDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="edit-approvals-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="edit-approvals-denied"
          eyebrow="CY · 截图与样片审批"
          title="无权访问截图与样片审批"
          description="该功能仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function EditUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="edit-approvals-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="edit-approvals-unavailable"
          eyebrow="CY · 截图与样片审批"
          title="截图与样片审批暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function EditPageView({ detail, project, navigation, activeKey }: ProjectPageContext) {
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={`${entry.entry} ${styles.card}`}
        data-testid="edit-approvals-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <ReviewHeader detail={detail} project={project} current="edit-approvals" />
        <EditApprovalWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
