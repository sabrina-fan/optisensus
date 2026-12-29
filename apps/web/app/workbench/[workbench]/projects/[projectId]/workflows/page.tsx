import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { workflowBasePath } from '../../../../../../lib/workflow-client.ts'
import {
  loadProjectPage,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel } from '../../../../../../lib/workbench-model.ts'
import { ProjectContext } from '../../../../blocks/WorkspaceBlocks.tsx'
import blocks from '../../../../blocks/WorkspaceBlocks.module.css'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'

import { WorkflowWorkspace } from './WorkflowWorkspace.tsx'

export const metadata: Metadata = {
  title: '创作工作流 · Optisensus',
  description: '用画布节点、剪辑审批与分段复核样例按依赖推进业务流程，等待、完成和失败后仅恢复未完成步骤。',
}

export const dynamic = 'force-dynamic'

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export default async function WorkflowsPage({ params, searchParams }: ProjectPageProps) {
  const query = await searchParams
  const loaded = await loadProjectPage(await params, query.workspaceId, 'any')
  if (loaded.kind === 'denied') return <WorkflowsDenied />
  if (loaded.kind === 'unavailable')
    return <WorkflowsUnavailable message={loaded.message} workspaceId={queryString(query.workspaceId)} />
  return <WorkflowsPageView {...loaded.context} />
}

function WorkflowsDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workflows-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="workflows-denied"
          eyebrow="创作工作流"
          title="无权访问该项目的工作流"
          description="项目不存在，或当前账号未被授予该工作台项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function recoveryActions(workspaceId: string | undefined) {
  const retry = workspaceId ? '?workspaceId=' + encodeURIComponent(workspaceId) : '?'
  return [
    { label: '重新加载工作流', href: retry, tone: 'primary' as const },
    { label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' },
  ]
}

function WorkflowsUnavailable({
  message,
  workspaceId,
}: {
  message: string
  workspaceId: string | undefined
}) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workflows-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="workflows-unavailable"
          eyebrow="创作工作流"
          title="创作工作流暂不可用"
          description={message}
          actions={recoveryActions(workspaceId)}
        />
      </div>
    </AppShell>
  )
}

function WorkflowsPageView({ detail, project, navigation, activeKey }: ProjectPageContext) {
  const base = workflowBasePath(detail.workspace.id, detail.workbench, project.id)
  const permission = { canWrite: project.canWrite, label: permissionLabel(project.canWrite) }
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={blocks.workspace}
        data-testid="workflows-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={detail.workbench}
        data-can-write={String(project.canWrite)}
      >
        <WorkflowWorkspace
          context={
            <ProjectContext
              prefix="workflows"
              workspace={detail.workspace.name}
              project={project.name}
              permission={permission}
            />
          }
          backLink={
            <a
              className="os-button os-button--ghost back-link"
              href={`/workbench/${detail.workbench}?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="back-to-workbench"
            >
              返回工作台
            </a>
          }
          base={base}
          canWrite={project.canWrite}
          configure={detail.canConfigure}
        />
      </section>
    </WorkbenchShell>
  )
}
