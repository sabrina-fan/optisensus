import { CyProjectHeader } from '../../../../cy-start/CyProjectHeader.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import type { WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { EditorWorkspace } from './EditorWorkspace.tsx'
import { DeliveryPanel } from '../../../../DeliveryPanel.tsx'
import { DraftPanel } from '../../../../draft/DraftPanel.tsx'
import room from './room.module.css'
import styles from '../../../../cy-start/entry.module.css'

export const metadata: Metadata = {
  title: '工程剪辑 · Optisensus',
  description: '编排素材、字幕与时间线，替换首秒并以版本化修订另存，保留旧版与原音轨，核对预览与历史摘要。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type LoadedEditorPage =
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

async function resolveEditorPage(
  params: { workbench: string; projectId: string },
  query: { workspaceId?: string | string[] },
): Promise<LoadedEditorPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') return access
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

export default async function EditorPage({ params, searchParams }: PageProps) {
  const loaded = await resolveEditorPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <EditorDenied />
  if (loaded.kind === 'unavailable') return <EditorUnavailable message={loaded.message} />
  return <EditorPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
}

function EditorDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="editor-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="editor-denied"
          eyebrow="CY · 工程剪辑"
          title="无权访问该工程剪辑"
          description="工程剪辑仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function EditorUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="editor-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="editor-unavailable"
          eyebrow="CY · 工程剪辑"
          title="工程剪辑暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function EditorPageView({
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
        className={`${styles.entry} ${room.cut}`}
        data-mode="cut"
        data-testid="editor-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <CyProjectHeader detail={detail} project={project} current="editor" />
        <EditorWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          projectName={project.name}
          canWrite={project.canWrite}
        />
        <details className="os-card workbench-card" data-testid="editor-delivery-section">
          <summary>作品交付归档</summary>
          <DeliveryPanel detail={detail} />
        </details>
        <details className="os-card workbench-card" data-testid="editor-drafts-section">
          <summary>离线草稿与恢复</summary>
          <DraftPanel detail={detail} />
        </details>
      </section>
    </WorkbenchShell>
  )
}
