import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { permissionLabel, ROLE_LABELS, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { BundleShelf } from '../bundles/BundleShelf.tsx'
import { CyStart } from '../cy-start/CyStart.tsx'
import { DeliveryPanel } from '../DeliveryPanel.tsx'
import { DraftPanel } from '../draft/DraftPanel.tsx'
import { GalleryPanel } from '../gallery/GalleryPanel.tsx'
import { IcStart } from '../ic-start/IcStart.tsx'
import { JmStart } from '../jm-start/JmStart.tsx'
import { PersonalAssetsPanel } from '../personal-assets/PersonalAssetsPanel.tsx'
import { PromptPanel } from '../prompts/PromptPanel.tsx'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import { NewProject } from '../NewProject.tsx'
import { workbenchNames } from '../project-links.ts'
import { creationLinks, workspaceTools } from './project-links.ts'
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

function WorkspaceTools({ detail }: { detail: WorkbenchDetail }) {
  if (detail.workbench === 'cy') return <CyStart detail={detail} />
  if (detail.workbench === 'jm') return <JmStart detail={detail} />
  const tools = workspaceTools(detail.workbench, detail.workspace.id)
  if (!tools.length) return null
  return (
    <nav className={styles.tools} aria-label="画布创作">
      {tools.map(({ href, label, primary }) =>
        primary ? (
          <IcStart key={href} detail={detail} href={href} />
        ) : (
          <a key={href} className="detail-library-link" href={href}>
            {label}
          </a>
        ),
      )}
    </nav>
  )
}

function ProjectRows({ detail }: { detail: WorkbenchDetail }) {
  if (detail.projects.length === 0) {
    return (
      <StateView
        kind="empty"
        compact
        headingLevel={3}
        testId="detail-project-empty"
        title="该工作台暂无项目"
        description="项目创建后会显示在这里。"
        className="detail-project-empty"
      />
    )
  }
  return (
    <ul className="detail-project-list" data-testid="detail-project-list">
      {detail.projects.map((project) => (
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

function DetailMeta({ detail }: { detail: WorkbenchDetail }) {
  return (
    <dl className="meta">
      <div>
        <dt>工作空间</dt>
        <dd data-testid="detail-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>成员角色</dt>
        <dd data-testid="detail-role" data-role={detail.role}>
          {ROLE_LABELS[detail.role]}
        </dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="detail-permission" data-can-write={String(detail.canWrite)}>
          {permissionLabel(detail.canWrite)}
        </dd>
      </div>
      <div>
        <dt>创作工具</dt>
        <dd>
          <span data-testid="detail-workbench">{workbenchNames[detail.workbench]}</span>
        </dd>
      </div>
    </dl>
  )
}

function DetailHeader({ detail }: { detail: WorkbenchDetail }) {
  const query = encodeURIComponent(detail.workspace.id)
  return (
    <div className="head">
      <div>
        <p className="eyebrow" data-testid="detail-workbench-label">
          {detail.label}
        </p>
        <h1>{workbenchNames[detail.workbench]}</h1>
      </div>
      <div className="detail-header-actions">
        <a
          className="os-button os-button--ghost"
          href={`/workbench/settings/models?workspaceId=${query}&workbench=${detail.workbench}`}
          data-testid="detail-model-settings-link"
        >
          模型配置
        </a>
        {detail.workbench === 'ic' ? (
          <a
            className="os-button os-button--ghost"
            href={`/ic-010/assistant-lab?workspaceId=${query}`}
            data-testid="detail-assistant-lab-link"
          >
            画布助手
          </a>
        ) : null}
        <a className="os-button os-button--ghost back-link" href="/workbench" data-testid="back-to-overview">
          返回总览
        </a>
      </div>
    </div>
  )
}

function WorkbenchDetailView({
  detail,
  navigation,
}: {
  detail: WorkbenchDetail
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className="os-card workbench-card detail-card"
        data-testid="workbench-detail"
        data-workspace-id={detail.workspace.id}
        data-workbench={detail.workbench}
        data-role={detail.role}
      >
        <DetailHeader detail={detail} />
        <WorkspaceTools detail={detail} />
        <DetailMeta detail={detail} />
        <div className="detail-projects">
          <div className="section-head">
            <div>
              <h2>所属项目</h2>
            </div>
            {detail.canWrite && (
              <NewProject
                workspaceId={detail.workspace.id}
                workspaceName={detail.workspace.name}
                workbench={detail.workbench}
              />
            )}
            <span className="count-badge" data-testid="detail-project-count">
              {detail.projects.length} 个项目
            </span>
          </div>
          <ProjectRows detail={detail} />
        </div>
        <BundleShelf key={detail.workspace.id + ':' + detail.workbench} detail={detail} />
        <DeliveryPanel detail={detail} />
        {detail.workbench === 'cy' ? <GalleryPanel detail={detail} /> : null}
        {detail.workbench === 'ic' ? <PromptPanel detail={detail} /> : null}
        {detail.workbench === 'ic' ? <PersonalAssetsPanel detail={detail} /> : null}
        <DraftPanel detail={detail} />
      </section>
    </WorkbenchShell>
  )
}
