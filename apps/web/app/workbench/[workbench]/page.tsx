import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { permissionLabel, roleLabel, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { BundleShelf } from '../bundles/BundleShelf.tsx'
import { CyStart } from '../cy-start/CyStart.tsx'
import { IcStart } from '../ic-start/IcStart.tsx'
import { JmStart } from '../jm-start/JmStart.tsx'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import { NewProject } from '../NewProject.tsx'
import { workbenchNames } from '../project-links.ts'
import { creationLinks, workspaceTools } from './project-links.ts'
import { StudioEntries } from './StudioEntries.tsx'
import { StudioTools } from './StudioTools.tsx'
import { ProjectCover } from '../ProjectCover.tsx'
import layout from './studio-detail.module.css'
import styles from './project-links.module.css'

export const metadata: Metadata = {
  title: '工作台详情 · Optisensus',
  description: '按工作空间成员角色与开通范围展示指定工作台及所属项目。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

function queryWorkspaceId(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined
  return typeof value === 'string' ? value : ''
}

export default async function WorkbenchDetailPage({ params, searchParams }: PageProps) {
  const { workbench } = await params
  const query = await searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return <DetailUnavailable message="业务服务配置错误，请稍后重试" />
  const result = await loadWorkbenchAccess(baseUrl, cookie, workbench, queryWorkspaceId(query.workspaceId))
  if (result.kind === 'redirect') {
    redirect(result.to)
    return null
  }
  if (result.kind === 'unavailable') return <DetailUnavailable message={result.message} />
  if (result.kind === 'denied') return <WorkbenchDenied />
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  const navigation = listed.kind === 'data' ? buildShellNavigation(listed.data) : []
  return <WorkbenchDetailView detail={result.data} navigation={navigation} />
}

function WorkbenchDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workbench-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="workbench-denied"
          eyebrow="WORKBENCH · 访问受限"
          title="无权访问该工作台"
          description="工作台不存在，或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function DetailUnavailable({ message }: { message: string }) {
  return (
    <AppShell
      brand={PUBLIC_BRAND}
      offlineCopy={SHELL_OFFLINE_COPY}
      testId="workbench-detail-unavailable-shell"
    >
      <div className="state-page">
        <StateView
          kind="error"
          testId="workbench-detail-unavailable"
          eyebrow="WORKBENCH · 工作台详情"
          title="工作台暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

type ProjectLink = {
  className: string
  href: string
  testId: string
  label: string
}

function projectLinks(workbench: string, projectId: string, query: string): ProjectLink[] {
  const prefix = `/workbench/${workbench}/projects/${encodeURIComponent(projectId)}`
  const href = (path: string): string => `${prefix}/${path}?workspaceId=${query}`
  const links: ProjectLink[] = []
  if (workbench === 'cy') {
    links.push(
      {
        className: 'detail-library-link',
        href: href('library'),
        testId: 'detail-library-link',
        label: '素材库',
      },
      {
        className: 'detail-library-link',
        href: href('frame-jobs') + '&studio=1',
        testId: 'detail-frame-jobs-link',
        label: '取帧任务',
      },
      {
        className: 'detail-library-link',
        href: href('books'),
        testId: 'detail-book-studio-link',
        label: '图书工作室',
      },
    )
  }
  if (workbench === 'ic') {
    links.push(
      {
        className: 'detail-library-link',
        href: href('image-workflows'),
        testId: 'detail-image-workflows-link',
        label: '图片工作流',
      },
      {
        className: 'detail-library-link',
        href: href('video'),
        testId: 'detail-ic-video-link',
        label: 'AI 视频创作',
      },
    )
  }
  if (workbench === 'jm') {
    links.push({
      className: 'detail-library-link',
      href: href('narration'),
      testId: 'detail-jm-narration-link',
      label: '口播任务',
    })
  }
  links.push({
    className: 'detail-workflow-link',
    href: href('workflows'),
    testId: 'detail-workflow-link',
    label: '创作工作流',
  })
  return links
}

function ProjectLinks({
  workbench,
  projectId,
  workspaceId,
}: {
  workbench: WorkbenchDetail['workbench']
  projectId: string
  workspaceId: string
}) {
  const query = encodeURIComponent(workspaceId)
  const extra = creationLinks(workbench, workspaceId, projectId)
  return (
    <div className={`detail-project-links ${styles.links}`}>
      {projectLinks(workbench, projectId, query).map((link) => (
        <a key={link.testId} className={link.className} href={link.href} data-testid={link.testId}>
          {link.label}
        </a>
      ))}
      {extra.length > 0 ? (
        <details className={styles.more}>
          <summary>更多创作</summary>
          <div className={styles.options}>
            {extra.map(({ href, label }) => (
              <a key={href} className="detail-library-link" href={href}>
                {label}
              </a>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  )
}

function recentFirst(detail: WorkbenchDetail) {
  return {
    ...detail,
    projects: [...detail.projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  }
}

function recentProject(detail: WorkbenchDetail) {
  return { ...detail, projects: detail.projects.slice(0, 1) }
}

function WorkspaceTools({ detail }: { detail: WorkbenchDetail }) {
  if (detail.workbench === 'cy') return <CyStart detail={detail} />
  if (detail.workbench === 'jm') return <JmStart detail={recentProject(detail)} />
  const tools = workspaceTools(detail.workbench, detail.workspace.id)
  if (!tools.length) return null
  return (
    <nav className={layout.canvas} aria-label="画布创作">
      <ProjectCover kind="ic" />
      <div>
        <h2>画布项目</h2>
        {tools.map(({ href, label, primary }) =>
          primary ? (
            <IcStart key={href} detail={detail} href={href} />
          ) : (
            <a key={href} className="detail-library-link" href={href}>
              {label}
            </a>
          ),
        )}
      </div>
    </nav>
  )
}

function ProjectRows({
  detail,
  projects,
}: {
  detail: WorkbenchDetail
  projects: WorkbenchDetail['projects']
}) {
  return (
    <ul className="detail-project-list">
      {projects.map((project) => (
        <li
          key={project.id}
          data-testid="detail-project-item"
          data-project-id={project.id}
          data-can-write={String(project.canWrite)}
        >
          <span>{project.name}</span>
          <span
            className="permission-badge"
            data-testid="detail-project-permission"
            data-can-write={String(project.canWrite)}
          >
            {permissionLabel(project.canWrite)}
          </span>
          <ProjectLinks
            workbench={detail.workbench}
            projectId={project.id}
            workspaceId={detail.workspace.id}
          />
        </li>
      ))}
    </ul>
  )
}

function DetailHeader({ detail }: { detail: WorkbenchDetail }) {
  return (
    <header className={layout.heading}>
      <div>
        <div className={layout.context}>
          <span data-testid="detail-workspace-name">{detail.workspace.name}</span>
          <span data-testid="detail-permission" data-can-write={String(detail.canWrite)}>
            {permissionLabel(detail.canWrite)}
          </span>
        </div>
        <h1 data-testid="detail-workbench">{workbenchNames[detail.workbench]}</h1>
      </div>
      <a href="/workbench" data-testid="back-to-overview">
        返回总览
      </a>
    </header>
  )
}

function ProjectDirectory({ detail }: { detail: WorkbenchDetail }) {
  const [recent, ...others] = detail.projects
  return (
    <section className={layout.directory} aria-label="项目快捷入口">
      <div className={layout.heading}>
        <h2>
          {recent ? '最近项目' : '开始创作'}{' '}
          <small data-testid="detail-project-count">{detail.projects.length} 个项目</small>
        </h2>
        {detail.canWrite && (
          <NewProject
            workspaceId={detail.workspace.id}
            workspaceName={detail.workspace.name}
            workbench={detail.workbench}
          />
        )}
      </div>
      {recent ? (
        <div data-testid="detail-project-list">
          <ProjectRows detail={detail} projects={detail.projects.slice(0, 1)} />
          {others.length > 0 && (
            <details className={layout.disclosure}>
              <summary>其他项目（{others.length}）</summary>
              <ProjectRows detail={detail} projects={others} />
            </details>
          )}
        </div>
      ) : (
        <p data-testid="detail-project-empty">
          {detail.canWrite ? '暂无项目，创建后将直接打开创作页。' : '暂无可查看的项目。'}
        </p>
      )}
    </section>
  )
}

function Settings({ detail }: { detail: WorkbenchDetail }) {
  const query = encodeURIComponent(detail.workspace.id)
  return (
    <details className={layout.disclosure}>
      <summary>工作空间与设置</summary>
      <div className={layout.settings}>
        <span data-testid="detail-workbench-label">{detail.label}</span>
        <span data-testid="detail-role" data-role={detail.role}>
          {roleLabel(detail)}
        </span>
        <a
          href={`/workbench/settings/models?workspaceId=${query}&workbench=${detail.workbench}`}
          data-testid="detail-model-settings-link"
        >
          模型配置
        </a>
        {detail.canManageMembers && (
          <a href={'/admin/roles?space=' + query + '&only=' + detail.workbench}>成员管理</a>
        )}
        {detail.workbench === 'ic' && (
          <a href={`/ic-010/assistant-lab?workspaceId=${query}`} data-testid="detail-assistant-lab-link">
            画布助手
          </a>
        )}
      </div>
    </details>
  )
}

function WorkbenchDetailView({
  detail,
  navigation,
}: {
  detail: WorkbenchDetail
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const ordered = recentFirst(detail)
  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className={layout.studio}
        data-testid="workbench-detail"
        data-workspace-id={detail.workspace.id}
        data-workbench={detail.workbench}
        data-role={detail.role}
      >
        <StudioEntries>
          <DetailHeader detail={detail} />
          <div className={layout.start}>
            <WorkspaceTools detail={ordered} />
          </div>
          <ProjectDirectory detail={ordered} />
          <Settings detail={detail} />
        </StudioEntries>
        <BundleShelf key={detail.workspace.id + ':' + detail.workbench} detail={detail} />
        <StudioTools key={detail.workspace.id + ':' + detail.workbench + ':tools'} detail={detail} />
      </section>
    </WorkbenchShell>
  )
}
