import { ProjectUnavailable } from '../ProjectUnavailable.tsx'
import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { loadProjectPage, type ProjectPageProps } from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { EditRevisionWorkspace } from './EditRevisionWorkspace.tsx'
import styles from './edit-revision.module.css'

export const metadata: Metadata = {
  title: '取帧批注与版本改片 · Optisensus',
  description:
    '从播放器附图并绑定时间码与目标修订，使用版本化模板与受控模型生成结构化配方补丁，预览审批后应用并支持撤销追溯。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: ProjectPageProps['params']
  searchParams: Promise<{
    workspaceId?: string | string[]
    editId?: string | string[]
    studio?: string | string[]
  }>
}

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function StateFallback({
  shellTestId,
  testId,
  kind,
  title,
  description,
  action,
}: {
  shellTestId: string
  testId: string
  kind: 'forbidden' | 'empty'
  title: string
  description: string
  action?: { label: string; href: string; testId: string }
}) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId={shellTestId}>
      <div className="state-page">
        <StateView
          kind={kind}
          testId={testId}
          eyebrow="CY · 取帧批注与改片"
          title={title}
          description={description}
          {...(action ? { actions: [action] } : {})}
        />
      </div>
    </AppShell>
  )
}

function RevisionsHeader({
  detail,
  project,
  back,
}: {
  back: string
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
}) {
  return (
    <>
      <div className="head">
        <div>
          <p className="eyebrow">CY · {project.name}</p>
          <h1>取帧批注与改片</h1>
          <p className="lede">暂停在要改的画面，附图写下意见。核对改片预览后再确认应用。</p>
        </div>
        <a className="os-button os-button--ghost back-link" href={back} data-testid="back-to-edit-approvals">
          返回审批流程
        </a>
      </div>
      <details className={styles.diagnostics}>
        <summary>项目与权限 · {permissionLabel(project.canWrite)}</summary>
        <dl className="meta">
          <div>
            <dt>工作空间</dt>
            <dd>{detail.workspace.name}</dd>
          </div>
          <div>
            <dt>项目</dt>
            <dd>{project.name}</dd>
          </div>
          <div>
            <dt>操作权限</dt>
            <dd data-testid="revisions-permission" data-can-write={String(project.canWrite)}>
              {permissionLabel(project.canWrite)}
            </dd>
          </div>
        </dl>
      </details>
    </>
  )
}

function approvalHref(workspaceId: string, projectId: string, editId: string | undefined, studio: boolean) {
  const params = new URLSearchParams({ workspaceId })
  if (editId) params.set('editId', editId)
  if (studio) params.set('studio', '1')
  return '/workbench/cy/projects/' + encodeURIComponent(projectId) + '/edit-approvals?' + params
}

async function resolvePageContext(props: PageProps) {
  const route = await props.params
  const query = await props.searchParams
  const loaded = await loadProjectPage(route, queryString(query.workspaceId), 'cy')
  if (loaded.kind === 'unavailable') return loaded
  if (loaded.kind !== 'ready') return { kind: 'denied' as const }
  const { detail, project } = loaded.context
  const editId = queryString(query.editId)
  const back = approvalHref(detail.workspace.id, project.id, editId, query.studio === '1')
  if (!editId) return { kind: 'missing' as const, back }
  return { kind: 'ok' as const, ...loaded.context, editId, back }
}

function renderNonOk(ctx: Exclude<Awaited<ReturnType<typeof resolvePageContext>>, { kind: 'ok' }>) {
  if (ctx.kind === 'unavailable')
    return (
      <ProjectUnavailable
        testId="revisions-unavailable"
        eyebrow="CY · 取帧批注与改片"
        title={ctx.source === 'configuration' ? '业务服务配置错误' : '取帧批注与改片暂不可用'}
        message={ctx.source === 'configuration' ? '请稍后重试' : ctx.message}
      />
    )
  if (ctx.kind === 'denied')
    return (
      <StateFallback
        shellTestId="revisions-denied-shell"
        testId="revisions-denied"
        kind="forbidden"
        title="无权访问取帧批注与改片"
        description="该功能仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
        action={{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }}
      />
    )
  return (
    <StateFallback
      shellTestId="revisions-missing-shell"
      testId="revisions-missing-edit"
      kind="empty"
      title="先选择要改的作品"
      description="在截图与样片审批中打开对应的审批记录，再进入取帧批注与改片。"
      action={{
        label: '返回审批流程',
        href: ctx.back,
        testId: 'back-to-approvals',
      }}
    />
  )
}

export default async function EditRevisionsPage(props: PageProps) {
  const ctx = await resolvePageContext(props)
  if (ctx.kind !== 'ok') return renderNonOk(ctx)
  return (
    <WorkbenchShell navigation={ctx.navigation} activeKey={ctx.activeKey}>
      <section
        className={`os-card workbench-card detail-card ${styles.card}`}
        data-testid="revisions-page"
        data-workspace-id={ctx.detail.workspace.id}
        data-project-id={ctx.project.id}
        data-edit-id={ctx.editId}
        data-can-write={String(ctx.project.canWrite)}
      >
        <RevisionsHeader back={ctx.back} detail={ctx.detail} project={ctx.project} />
        <CyProjectNav workspaceId={ctx.detail.workspace.id} projectId={ctx.project.id} current="revisions" />
        <EditRevisionWorkspace
          key={`${ctx.detail.workspace.id}:${ctx.project.id}:${ctx.editId}`}
          workspaceId={ctx.detail.workspace.id}
          projectId={ctx.project.id}
          editId={ctx.editId}
          canWrite={ctx.project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
