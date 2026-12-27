import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { EditApprovalWorkspace } from './EditApprovalWorkspace.tsx'
import styles from './edit-approval.module.css'

export const metadata: Metadata = {
  title: '截图与样片审批 · Optisensus',
  description:
    '分别确认画面截图与样片，锁定快照并渲染可播放样片与成片，记录审核人、版本、确认与退回原因；换版或撤销后旧确认失效。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type LoadedEditPage =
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

async function resolveEditPage(
  params: { workbench: string; projectId: string },
  query: { workspaceId?: string | string[] },
): Promise<LoadedEditPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') {
    return access
  }
  if (access.data.workbench !== 'cy') return { kind: 'denied' }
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

export default async function EditApprovalsPage({ params, searchParams }: PageProps) {
  const loaded = await resolveEditPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <EditDenied />
  if (loaded.kind === 'unavailable') return <EditUnavailable message={loaded.message} />
  return <EditPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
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

function EditPageMeta({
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
        <dd data-testid="edit-approvals-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="edit-approvals-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="edit-approvals-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function EditPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}>
      <section
        className={`os-card workbench-card detail-card ${styles.card}`}
        data-testid="edit-approvals-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">CY · 截图与样片审批</p>
            <h1>截图与样片审批 · 画面与样片分步审批</h1>
            <p className="lede">
              项目「{project.name}
              」：先确认三套排版画面或参考片同区间 3
              个关键帧并锁定快照生成样片，再确认样片生成成片；换版或撤销后旧确认不能放行。
            </p>
          </div>
          <div className={styles.actions}>
            <a
              className="os-button os-button--ghost back-link"
              href={`/workbench/cy?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="back-to-workbench"
            >
              返回工作台
            </a>
            <a
              className="os-button os-button--ghost"
              href={`/workbench/cy/projects/${encodeURIComponent(project.id)}/history?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="edit-history-link"
            >
              版本历史与回收
            </a>
          </div>
        </div>
        <EditPageMeta detail={detail} project={project} />
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="edit-approvals" />
        <EditApprovalWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
