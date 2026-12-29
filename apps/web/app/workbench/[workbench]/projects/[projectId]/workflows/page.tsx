import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { workflowBasePath } from '../../../../../../lib/workflow-client.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import styles from './workflows.module.css'
import { WorkflowWorkspace } from './WorkflowWorkspace.tsx'

export const metadata: Metadata = {
  title: '创作工作流 · Optisensus',
  description: '用画布节点、剪辑审批与分段复核样例按依赖推进业务流程，等待、完成和失败后仅恢复未完成步骤。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type PageQuery = { workspaceId?: string | string[] | undefined }

type LoadedWorkflowsPage =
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

async function resolveWorkflowsPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedWorkflowsPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') {
    return access
  }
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

export default async function WorkflowsPage({ params, searchParams }: PageProps) {
  const query = await searchParams
  const loaded = await resolveWorkflowsPage(await params, query)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <WorkflowsDenied />
  if (loaded.kind === 'unavailable')
    return <WorkflowsUnavailable message={loaded.message} workspaceId={queryString(query.workspaceId)} />
  return <WorkflowsPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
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

function WorkflowsPageMeta({
  detail,
  project,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
}) {
  return (
    <dl className={styles.context}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="workflows-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="workflows-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="workflows-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function WorkflowsPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const base = workflowBasePath(detail.workspace.id, detail.workbench, project.id)
  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className={styles.workspace}
        data-testid="workflows-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={detail.workbench}
        data-can-write={String(project.canWrite)}
      >
        <div className={styles.head}>
          <div>
            <p className="eyebrow">{detail.label}</p>
            <h1>创作工作流</h1>
          </div>
          <a
            className="os-button os-button--ghost back-link"
            href={`/workbench/${detail.workbench}?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
            data-testid="back-to-workbench"
          >
            返回工作台
          </a>
        </div>
        <WorkflowsPageMeta detail={detail} project={project} />
        <WorkflowWorkspace base={base} canWrite={project.canWrite} configure={detail.canConfigure} />
      </section>
    </WorkbenchShell>
  )
}
