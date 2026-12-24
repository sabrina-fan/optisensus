import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { loadWorkbenchAccess } from '../../../lib/workbench-access.ts'
import { permissionLabel, ROLE_LABELS, type WorkbenchDetail } from '../../../lib/workbench-model.ts'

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
  return <WorkbenchDetailView detail={result.data} />
}

function WorkbenchDenied() {
  return (
    <main className="shell">
      <section className="card auth-card denied-card" data-testid="workbench-denied">
        <p className="eyebrow">WORKBENCH · 访问受限</p>
        <h1>无权访问该工作台</h1>
        <p className="lede" role="alert">
          工作台不存在，或当前账号未被授予访问权限。
        </p>
        <p className="auth-links">
          <a href="/workbench" data-testid="back-to-overview">
            返回工作空间总览
          </a>
        </p>
      </section>
    </main>
  )
}

function DetailUnavailable({ message }: { message: string }) {
  return (
    <main className="shell">
      <section className="card auth-card" data-testid="workbench-detail-unavailable">
        <p className="eyebrow">WORKBENCH · 工作台详情</p>
        <h1>工作台暂不可用</h1>
        <p className="lede" role="alert">
          {message}
        </p>
        <p className="auth-links">
          <a href="/workbench">返回工作空间总览</a>
        </p>
      </section>
    </main>
  )
}

function ProjectRows({ detail }: { detail: WorkbenchDetail }) {
  if (detail.projects.length === 0) {
    return (
      <p className="workspace-empty" data-testid="detail-project-empty">
        该工作台暂无项目。
      </p>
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

function WorkbenchDetailView({ detail }: { detail: WorkbenchDetail }) {
  return (
    <main className="shell">
      <section
        className="card workbench-card detail-card"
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
          <a className="ghost back-link" href="/workbench" data-testid="back-to-overview">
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
      </section>
    </main>
  )
}
