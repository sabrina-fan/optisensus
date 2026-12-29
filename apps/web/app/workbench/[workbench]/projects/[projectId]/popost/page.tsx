import {
  requireProjectSession,
  loadProjectForSession,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { ProjectToolbar, ProjectContext } from '../../../../blocks/WorkspaceBlocks.tsx'
import blocks from '../../../../blocks/WorkspaceBlocks.module.css'
import { hypitSessionKey } from '../../../../../../lib/hypit-session.ts'
import { loginFingerprint, type Transfer } from './handoff-access.ts'
import type { Metadata } from 'next'
import { AppShell, StateView } from '@optisensus/ui'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { permissionLabel } from '../../../../../../lib/workbench-model.ts'
import { PopostWorkspace } from './PopostWorkspace.tsx'
import styles from './popost.module.css'

export const metadata: Metadata = {
  title: 'Popost 场景渲染与打包 · Optisensus',
  description:
    '编排多镜头场景与旁白授权，预览联系表，经隔离沙箱渲染整片并打包 ZIP，解包核对时长、字体、音轨与摘要。',
}

export const dynamic = 'force-dynamic'

type PopostPageProps = {
  params: ProjectPageProps['params']
  searchParams: Promise<PopostQuery>
}

type PopostQuery = { workspaceId?: string | string[]; from?: string | string[]; handoff?: string | string[] }

async function handoffScope(
  base: string,
  query: PopostQuery,
  cookie: string,
  workspaceId: string,
  projectId: string,
): Promise<Transfer | null> {
  const handoff = typeof query.handoff === 'string' ? query.handoff : ''
  if (query.from !== 'hypit' || !handoff) return null
  return {
    login: await loginFingerprint(base, cookie).catch(() => ''),
    session: hypitSessionKey(cookie, workspaceId, projectId),
    workspaceId,
    projectId,
    handoff,
  }
}

export default async function PopostPage({ params, searchParams }: PopostPageProps) {
  const query = await searchParams
  const session = await requireProjectSession()
  const loaded = await loadProjectForSession(session, await params, query.workspaceId, 'ic')
  if (loaded.kind === 'denied') return <PopostDenied />
  if (loaded.kind === 'unavailable') return <PopostUnavailable message={loaded.message} />
  const { detail, project } = loaded.context
  const handoff = session.baseUrl
    ? await handoffScope(session.baseUrl, query, session.cookie, detail.workspace.id, project.id)
    : null
  return <PopostPageView {...loaded.context} handoff={handoff} />
}

function PopostDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="popost-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="popost-denied"
          eyebrow="IC · Popost 场景渲染与打包"
          title="无权访问场景创作"
          description="Popost 场景创作仅属于 IC 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function PopostUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="popost-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="popost-unavailable"
          eyebrow="IC · Popost 场景渲染与打包"
          title="场景创作暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function PopostPageView({
  handoff,
  detail,
  project,
  navigation,
  activeKey,
}: ProjectPageContext & { handoff: Transfer | null }) {
  const backHref = `/workbench/ic?workspaceId=${encodeURIComponent(detail.workspace.id)}`
  const permission = { canWrite: project.canWrite, label: permissionLabel(project.canWrite) }
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={blocks.workspace + ' ' + styles.surface}
        data-testid="popost-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <ProjectToolbar
          title="Popost 创作"
          context={
            <ProjectContext
              prefix="popost"
              workspace={detail.workspace.name}
              project={project.name}
              permission={permission}
            />
          }
          actions={
            <>
              <a href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(detail.workspace.id) + '#ic-data'}>
                浏览随包创作资料
              </a>
              <a href={backHref} data-testid="back-to-workbench">
                返回工作台
              </a>
            </>
          }
        />
        <PopostWorkspace
          handoff={handoff}
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
