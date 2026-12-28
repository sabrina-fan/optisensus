import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import {
  imageWorkflowBasePath,
  workbenchCanvasesBasePath,
  workbenchTemplatesBasePath,
} from '../../../../../../lib/image-workflow-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { ImageWorkflowWorkspace } from './ImageWorkflowWorkspace.tsx'

export const metadata: Metadata = {
  title: '图片工作流 · Optisensus',
  description: '将图片工作流模板绑定到画布配置节点，批量运行至少两项并查看版本、进度、归档、查单与取消。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type PageQuery = { workspaceId?: string | string[] | undefined }

type LoadedImageWorkflowsPage =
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

async function resolveImageWorkflowsPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedImageWorkflowsPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') {
    return access
  }
  if (access.data.workbench !== 'ic') return { kind: 'denied' }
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

export default async function ImageWorkflowsPage({ params, searchParams }: PageProps) {
  const loaded = await resolveImageWorkflowsPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <ImageWorkflowsDenied />
  if (loaded.kind === 'unavailable') return <ImageWorkflowsUnavailable message={loaded.message} />
  return (
    <ImageWorkflowsPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
  )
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

function ImageWorkflowsPageMeta({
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
        <dd data-testid="image-workflows-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="image-workflows-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="image-workflows-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function ImageWorkflowsPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const base = imageWorkflowBasePath(detail.workspace.id, detail.workbench, project.id)
  const templatesBase = workbenchTemplatesBasePath(detail.workspace.id, detail.workbench)
  const canvasesBase = workbenchCanvasesBasePath(detail.workspace.id, detail.workbench)
  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className="os-card workbench-card detail-card"
        data-testid="image-workflows-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={detail.workbench}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">{detail.workbench.toUpperCase()} · 图片工作流</p>
            <h1>图片工作流</h1>
            <p className="lede">
              项目「{project.name}
              」：将模板绑定到画布配置节点，批量运行至少两项图片工作流，固定模板版本与快照哈希，查看进度与归档，异步查单和取消单项不覆盖已成功项。
            </p>
          </div>
          <a
            className="os-button os-button--ghost back-link"
            href={`/workbench/${detail.workbench}?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
            data-testid="back-to-workbench"
          >
            返回工作台
          </a>
        </div>
        <ImageWorkflowsPageMeta detail={detail} project={project} />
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
