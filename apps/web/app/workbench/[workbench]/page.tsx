import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { permissionLabel, ROLE_LABELS, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { DeliveryPanel } from '../DeliveryPanel.tsx'
import { DraftPanel } from '../draft/DraftPanel.tsx'
import { GalleryPanel } from '../gallery/GalleryPanel.tsx'
import { PersonalAssetsPanel } from '../personal-assets/PersonalAssetsPanel.tsx'
import { PromptPanel } from '../prompts/PromptPanel.tsx'
import { WorkbenchShell } from '../WorkbenchShell.tsx'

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

function ProjectRows({ detail }: { detail: WorkbenchDetail }) {
  if (detail.projects.length === 0) {
    return (
      <StateView
        kind="empty"
        compact
        headingLevel={3}
        testId="detail-project-empty"
        title="该工作台暂无项目"
        description="当前工作台命名空间内还没有项目。"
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
          <div className="detail-project-links">
            {detail.workbench === 'cy' ? (
              <a
                className="detail-library-link"
                href={`/workbench/cy/projects/${project.id}/library?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
                data-testid="detail-library-link"
              >
                素材库
              </a>
            ) : null}
            <a
              className="detail-workflow-link"
              href={`/workbench/${detail.workbench}/projects/${project.id}/workflows?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
              data-testid="detail-workflow-link"
            >
              创作工作流
            </a>
          </div>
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
        <dt>工作台标识</dt>
        <dd>
          <code data-testid="detail-workbench">{detail.workbench}</code>
        </dd>
      </div>
    </dl>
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
        <div className="head">
          <div>
            <p className="eyebrow">WORKBENCH · 已开通工作台</p>
            <h1 data-testid="detail-workbench-label">{detail.label}</h1>
            <p className="lede">仅显示当前工作台命名空间内的项目，服务端按会话成员角色校验每次访问。</p>
          </div>
          <a
            className="os-button os-button--ghost back-link"
            href="/workbench"
            data-testid="back-to-overview"
          >
            返回总览
          </a>
        </div>
        <DetailMeta detail={detail} />
        <div className="detail-projects">
          <div className="section-head">
            <div>
              <h2>所属项目</h2>
              <p className="lede">按工作空间与不透明工作台命名空间归属校验。</p>
            </div>
            <span className="count-badge" data-testid="detail-project-count">
              {detail.projects.length} 个项目
            </span>
          </div>
          <ProjectRows detail={detail} />
        </div>
        <DeliveryPanel detail={detail} />
        {detail.workbench === 'cy' ? <GalleryPanel detail={detail} /> : null}
        {detail.workbench === 'ic' ? <PromptPanel detail={detail} /> : null}
        {detail.workbench === 'ic' ? <PersonalAssetsPanel detail={detail} /> : null}
        <DraftPanel detail={detail} />
      </section>
    </WorkbenchShell>
  )
}
