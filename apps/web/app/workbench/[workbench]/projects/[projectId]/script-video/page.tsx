import type { Metadata } from 'next'
import { AppShell, StateView } from '@optisensus/ui'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { ScriptVideoWorkspace } from './ScriptVideoWorkspace.tsx'
import styles from './script-video.module.css'

export const metadata: Metadata = {
  title: '脚本视频与示例副本 · Optisensus',
  description:
    '打开只读脚本视频示例，另存并修改个人副本，预览节点连线，经统一模型网关生成 AI 分镜与视频，隔离渲染、归档并下载。',
}

export const dynamic = 'force-dynamic'

type ScriptVideoPageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type ScriptProject = { id: string; name: string; canWrite: boolean }
type ShellNavigation = ReturnType<typeof buildShellNavigation>

type LoadedScriptVideoPage =
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'denied' }
  | { kind: 'ready'; detail: WorkbenchDetail; project: ScriptProject; navigation: ShellNavigation }

function workspaceIdOf(query: { workspaceId?: string | string[] }): string | undefined {
  return Array.isArray(query.workspaceId) ? undefined : query.workspaceId
}

function projectViewOf(project: { id: string; name: string; canWrite: boolean }): ScriptProject {
  return { id: project.id, name: project.name, canWrite: project.canWrite }
}

async function resolveScriptVideoPage(
  params: { workbench: string; projectId: string },
  query: { workspaceId?: string | string[] },
): Promise<LoadedScriptVideoPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchAccess(baseUrl, cookie, params.workbench, workspaceIdOf(query))
  if (access.kind !== 'data') return access
  if (access.data.workbench !== 'ic') return { kind: 'denied' }
  const project = access.data.projects.find((entry) => entry.id === params.projectId)
  if (!project) return { kind: 'denied' }
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') return listed
  const navigation = listed.kind === 'data' ? buildShellNavigation(listed.data) : []
  return {
    kind: 'ready',
    detail: access.data,
    project: projectViewOf(project),
    navigation,
  }
}

export default async function ScriptVideoPage({ params, searchParams }: ScriptVideoPageProps) {
  const loaded = await resolveScriptVideoPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <ScriptVideoDenied />
  if (loaded.kind === 'unavailable') return <ScriptVideoUnavailable message={loaded.message} />
  return (
    <ScriptVideoPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
  )
}

function ScriptVideoDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="script-video-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="script-video-denied"
          eyebrow="IC · 脚本视频与示例副本"
          title="无权访问脚本视频"
          description="脚本视频仅属于 IC 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ScriptVideoUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="script-video-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="script-video-unavailable"
          eyebrow="IC · 脚本视频与示例副本"
          title="脚本视频暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ScriptVideoPageMeta({ detail, project }: { detail: WorkbenchDetail; project: ScriptProject }) {
  const rows = [
    { label: '工作空间', text: detail.workspace.name, testId: 'script-video-workspace-name' },
    { label: '项目', text: project.name, testId: 'script-video-project-name' },
    {
      label: '操作权限',
      text: permissionLabel(project.canWrite),
      testId: 'script-video-permission',
      canWrite: project.canWrite,
    },
  ]
  return (
    <dl className="meta">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd
            data-testid={row.testId}
            {...(row.canWrite === undefined ? {} : { 'data-can-write': String(row.canWrite) })}
          >
            {row.text}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function ScriptVideoPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: ScriptProject
  navigation: ShellNavigation
}) {
  const shellKey = workbenchNavigationKey(detail.workspace.id, 'ic')
  const backHref = `/workbench/ic?workspaceId=${encodeURIComponent(detail.workspace.id)}`
  const cardProps = {
    'data-testid': 'script-video-page',
    'data-workspace-id': detail.workspace.id,
    'data-project-id': project.id,
    'data-can-write': String(project.canWrite),
  }
  return (
    <WorkbenchShell navigation={navigation} activeKey={shellKey}>
      <section className={`os-card workbench-card detail-card ${styles.card}`} {...cardProps}>
        <div className="head">
          <div>
            <p className="eyebrow">IC · 脚本视频与示例副本</p>
            <h1>脚本视频 · 只读示例、个人副本与隔离渲染</h1>
            <p className="lede">
              项目「{project.name}
              」：打开只读随包示例，另存个人副本后修改文案与设置，预览节点连线；启用 AI
              分镜或自动生成后按条执行并可重试失败项；经隔离渲染输出 MP4，归档到交付服务后申请下载授权。
            </p>
            <a href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(detail.workspace.id) + '#ic-data'}>
              浏览随包创作资料
            </a>
          </div>
          <a className="os-button os-button--ghost back-link" href={backHref} data-testid="back-to-workbench">
            返回工作台
          </a>
        </div>
        <ScriptVideoPageMeta detail={detail} project={project} />
        <ScriptVideoWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
