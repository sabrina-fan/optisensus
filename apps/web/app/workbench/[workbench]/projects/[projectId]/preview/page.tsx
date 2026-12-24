import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { previewBasePath } from '../../../../../../lib/preview-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { PreviewWorkspace } from './PreviewWorkspace.tsx'

export const metadata: Metadata = {
  title: '浏览器预览 · Optisensus',
  description: '为 4K 素材生成低分辨率代理视频，处理旋转与变帧率映射，按用户隔离缓存并保护使用中的代理。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{
    workspaceId?: string | string[]
    assetId?: string | string[]
    versionId?: string | string[]
  }>
}

type PageQuery = {
  workspaceId?: string | string[] | undefined
  assetId?: string | string[] | undefined
  versionId?: string | string[] | undefined
}

type LoadedPreviewPage =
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
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

async function resolvePreviewPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedPreviewPage> {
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

export default async function PreviewPage({ params, searchParams }: PageProps) {
  const query = await searchParams
  const loaded = await resolvePreviewPage(await params, query)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <PreviewDenied />
  if (loaded.kind === 'unavailable') {
    return <PreviewUnavailable message={loaded.message} />
  }
  return (
    <PreviewPageView
      detail={loaded.detail}
      project={loaded.project}
      navigation={loaded.navigation}
      initialAssetId={queryString(query.assetId) ?? ''}
      initialVersionId={queryString(query.versionId) ?? ''}
    />
  )
}

function PreviewDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="preview-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="preview-denied"
          eyebrow="浏览器预览"
          title="无权访问该项目的素材预览"
          description="项目不存在，或当前账号未被授予该工作台项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function PreviewUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="preview-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="preview-unavailable"
          eyebrow="浏览器预览"
          title="素材预览暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function PreviewPageMeta({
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
        <dd data-testid="preview-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="preview-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="preview-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function PreviewPageView({
  detail,
  project,
  navigation,
  initialAssetId,
  initialVersionId,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
  initialAssetId: string
  initialVersionId: string
}) {
  const base = previewBasePath(detail.workspace.id, detail.workbench, project.id)
  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      <section
        className="os-card workbench-card detail-card"
        data-testid="preview-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench={detail.workbench}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">{detail.workbench.toUpperCase()} · 浏览器预览</p>
            <h1>浏览器预览与代理视频</h1>
            <p className="lede">
              项目「{project.name}」：为 4K
              素材生成低分辨率代理，处理旋转、变帧率与时间映射，按用户隔离缓存并显式提示缺帧。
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
        <PreviewPageMeta detail={detail} project={project} />
        <PreviewWorkspace
          base={base}
          canWrite={project.canWrite}
          initialAssetId={initialAssetId}
          initialVersionId={initialVersionId}
        />
      </section>
    </WorkbenchShell>
  )
}
