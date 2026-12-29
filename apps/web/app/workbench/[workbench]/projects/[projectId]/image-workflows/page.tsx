import { ProjectToolbar, ProjectContext } from '../../../../blocks/WorkspaceBlocks.tsx'
import blocks from '../../../../blocks/WorkspaceBlocks.module.css'
import styles from './image-workflows.module.css'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import {
  imageWorkflowBasePath,
  workbenchCanvasesBasePath,
  workbenchTemplatesBasePath,
} from '../../../../../../lib/image-workflow-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import {
  loadProjectPage,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { ImageWorkflowWorkspace } from './ImageWorkflowWorkspace.tsx'

export const metadata: Metadata = {
  title: '图片工作流 · Optisensus',
  description: '将图片工作流模板绑定到画布配置节点，生成图片并查看版本、进度、归档、查单与取消。',
}

export const dynamic = 'force-dynamic'

export default async function ImageWorkflowsPage({ params, searchParams }: ProjectPageProps) {
  const query = await searchParams
  const loaded = await loadProjectPage(await params, query.workspaceId, 'ic')
  if (loaded.kind === 'denied') return <ImageWorkflowsDenied />
  if (loaded.kind === 'unavailable') return <ImageWorkflowsUnavailable message={loaded.message} />
  return <ImageWorkflowsPageView {...loaded.context} />
}

function ImageWorkflowsDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="image-workflows-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="image-workflows-denied"
          eyebrow="图片工作流"
          title="无权访问该项目的图片工作流"
          description="图片工作流仅属于 IC 工作台；项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ImageWorkflowsUnavailable({ message }: { message: string }) {
  return (
    <AppShell
      brand={PUBLIC_BRAND}
      offlineCopy={SHELL_OFFLINE_COPY}
      testId="image-workflows-unavailable-shell"
    >
      <div className="state-page">
        <StateView
          kind="error"
          testId="image-workflows-unavailable"
          eyebrow="图片工作流"
          title="图片工作流暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ImageWorkflowsPageView({ detail, project, navigation, activeKey }: ProjectPageContext) {
  const base = imageWorkflowBasePath(detail.workspace.id, detail.workbench, project.id)
  const templatesBase = workbenchTemplatesBasePath(detail.workspace.id, detail.workbench)
  const canvasesBase = workbenchCanvasesBasePath(detail.workspace.id, detail.workbench)
  const permission = { canWrite: project.canWrite, label: permissionLabel(project.canWrite) }
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={blocks.workspace + ' ' + styles.surface}
        data-testid="image-workflows-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={detail.workbench}
        data-can-write={String(project.canWrite)}
      >
        <ProjectToolbar
          title="图片工作流"
          context={
            <ProjectContext
              prefix="image-workflows"
              workspace={detail.workspace.name}
              project={project.name}
              permission={permission}
            />
          }
          actions={
            <>
              <a
                href={`/workbench/${detail.workbench}?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
                data-testid="back-to-workbench"
              >
                返回工作台
              </a>
            </>
          }
        />
        <ImageWorkflowWorkspace
          key={base}
          base={base}
          templatesBase={templatesBase}
          canvasesBase={canvasesBase}
          canConfigure={detail.canConfigure ?? project.canWrite}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
