import { ProjectUnavailable } from '../ProjectUnavailable.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation.js'
import { loadWorkbench } from '../../../../workbench-session.ts'
import { VideoProjectAccess } from './VideoProjectAccess.tsx'
import { createHash } from 'node:crypto'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import {
  loadProjectForSession,
  requireProjectSession,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, roleLabel } from '../../../../../../lib/workbench-model.ts'
import { ProjectToolbar, ProjectContext } from '../../../../blocks/WorkspaceBlocks.tsx'
import blocks from '../../../../blocks/WorkspaceBlocks.module.css'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import styles from './studio.module.css'
import { VideoWorkspace } from './VideoWorkspace.tsx'

export const metadata: Metadata = {
  title: 'AI 视频创作 · Optisensus',
  description: '按授权视频模型能力提交提示词与参考输入，归档版本化视频资产并支持播放、下载、查单与失败恢复。',
}

export const dynamic = 'force-dynamic'

export default async function VideoPage({ params, searchParams }: ProjectPageProps) {
  const route = await params
  const query = await searchParams
  const session = await requireProjectSession()
  const loaded = await loadProjectForSession(session, route, query.workspaceId, 'video')
  if (loaded.kind === 'denied') return <VideoDenied />
  if (loaded.kind === 'unavailable')
    return (
      <ProjectUnavailable
        testId="video-unavailable"
        eyebrow="项目视频创作"
        title="AI 视频创作暂不可用"
        message={loaded.message}
      />
    )
  const identity = session.baseUrl ? await loadWorkbench(session.baseUrl, session.cookie) : null
  if (identity?.kind === 'redirect') redirect(identity.to)
  if (identity?.kind !== 'data' || !identity.data.user.id.trim())
    return (
      <ProjectUnavailable
        testId="video-unavailable"
        eyebrow="项目视频创作"
        title="AI 视频创作暂不可用"
        message="暂时无法确认登录账号，请刷新后重试。"
      />
    )
  const { detail, project } = loaded.context
  if (!detail.entitlementId) return <VideoDenied />
  const accountId = identity.data.user.id
  return (
    <VideoProjectAccess
      accountId={accountId}
      workspaceId={detail.workspace.id}
      workbench={detail.workbench}
      entitlementId={detail.entitlementId}
      role={detail.role}
      projectId={project.id}
      canWrite={project.canWrite}
    >
      <VideoPageView
        {...loaded.context}
        storageScope={accountId}
        legacyScope={legacyTaskScope(session.cookie)}
      />
    </VideoProjectAccess>
  )
}

function legacyTaskScope(cookie: string): string {
  return createHash('sha256')
    .update('optisensus.video.tasks.v1:' + cookie)
    .digest('hex')
}

function VideoDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="video-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="video-denied"
          eyebrow="项目视频创作"
          title="无权访问该项目的 AI 视频创作"
          description="项目不存在，或当前账号未被授予该项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function VideoPageView({
  detail,
  project,
  navigation,
  activeKey,
  storageScope,
  legacyScope,
}: ProjectPageContext & { storageScope: string; legacyScope: string }) {
  const query = encodeURIComponent(detail.workspace.id)
  const wb = detail.workbench === 'cy' ? 'cy' : 'ic'
  const role = { value: detail.role, label: roleLabel(detail) }
  const permission = { canWrite: project.canWrite, label: permissionLabel(project.canWrite) }
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={`${blocks.workspace} ${styles.studio}`}
        data-testid="video-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={wb}
        data-role={detail.role}
        data-can-write={String(project.canWrite)}
      >
        <ProjectToolbar
          title="AI 视频创作"
          context={
            <ProjectContext
              prefix="video"
              workspace={detail.workspace.name}
              project={project.name}
              role={role}
              permission={permission}
            />
          }
          actions={<VideoNavigation wb={wb} query={query} project={project} />}
        />

        <VideoWorkspace
          workbench={wb}
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
          storageScope={storageScope}
          legacyScope={legacyScope}
        />
      </section>
    </WorkbenchShell>
  )
}

function VideoNavigation({ wb, query, project }: { wb: string; query: string; project: { id: string } }) {
  return (
    <>
      <a className={styles.jump} href="#video-results">
        查看任务
      </a>
      {wb === 'ic' && (
        <a
          className="os-button os-button--ghost"
          href={`/workbench/${wb}/projects/${project.id}/workflows?workspaceId=${query}`}
          data-testid="video-workflow-link"
        >
          创作工作流
        </a>
      )}
      <a
        className="os-button os-button--ghost back-link"
        href={`/workbench/${wb}?workspaceId=${query}`}
        data-testid="back-to-workbench"
      >
        返回工作台
      </a>
    </>
  )
}
