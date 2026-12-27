import { hypitSessionKey } from '../../../../../../lib/hypit-session.ts'
import { loginFingerprint, type Transfer } from './handoff-access.ts'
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
import { PopostWorkspace } from './PopostWorkspace.tsx'
import styles from './popost.module.css'

export const metadata: Metadata = {
  title: 'Popost 场景渲染与打包 · Optisensus',
  description:
    '编排多镜头场景与旁白授权，预览联系表，经隔离沙箱渲染整片并打包 ZIP，解包核对时长、字体、音轨与摘要。',
}

export const dynamic = 'force-dynamic'

type PopostPageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<PopostQuery>
}

type PopostQuery = { workspaceId?: string | string[]; from?: string | string[]; handoff?: string | string[] }

type PopostProject = { id: string; name: string; canWrite: boolean }
type ShellNavigation = ReturnType<typeof buildShellNavigation>

type LoadedPopostPage =
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'denied' }
  | {
      kind: 'ready'
      handoff: Transfer | null
      detail: WorkbenchDetail
      project: PopostProject
      navigation: ShellNavigation
    }

function workspaceIdOf(query: { workspaceId?: string | string[] }): string | undefined {
  return Array.isArray(query.workspaceId) ? undefined : query.workspaceId
}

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

async function resolvePopostPage(
  params: { workbench: string; projectId: string },
  query: PopostQuery,
): Promise<LoadedPopostPage> {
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
    handoff: await handoffScope(baseUrl, query, cookie, access.data.workspace.id, project.id),
    detail: access.data,
    project: { id: project.id, name: project.name, canWrite: project.canWrite },
    navigation,
  }
}

export default async function PopostPage({ params, searchParams }: PopostPageProps) {
  const loaded = await resolvePopostPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <PopostDenied />
  if (loaded.kind === 'unavailable') return <PopostUnavailable message={loaded.message} />
  return (
    <PopostPageView
      handoff={loaded.handoff}
      detail={loaded.detail}
      project={loaded.project}
      navigation={loaded.navigation}
    />
  )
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

function PopostPageMeta({ detail, project }: { detail: WorkbenchDetail; project: PopostProject }) {
  const rows = [
    { label: '工作空间', text: detail.workspace.name, testId: 'popost-workspace-name' },
    { label: '项目', text: project.name, testId: 'popost-project-name' },
    { label: '操作权限', text: permissionLabel(project.canWrite), testId: 'popost-permission' },
  ]
  return (
    <dl className="meta">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd data-testid={row.testId}>{row.text}</dd>
        </div>
      ))}
    </dl>
  )
}

function PopostPageView({
  handoff,
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: PopostProject
  navigation: ShellNavigation
  handoff: Transfer | null
}) {
  const shellKey = workbenchNavigationKey(detail.workspace.id, 'ic')
  const backHref = `/workbench/ic?workspaceId=${encodeURIComponent(detail.workspace.id)}`
  return (
    <WorkbenchShell navigation={navigation} activeKey={shellKey}>
      <section
        className={`os-card workbench-card detail-card ${styles.card ?? ''}`}
        data-testid="popost-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <div className="head">
          <div>
            <p className="eyebrow">IC · Popost 场景渲染与打包</p>
            <h1>Popost · 场景编排、旁白授权与隔离渲染打包</h1>
            <p className="lede">
              项目「{project.name}
              」：编排多镜头场景与旁白授权，保留上传配音音轨并仅对无配音镜头合成；预览后渲染整片并打包
              ZIP，解包核对时长、镜头、字体、音轨与摘要；换旁白重渲染后旧成片摘要保持不变。
            </p>
            <a href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(detail.workspace.id) + '#ic-data'}>
              浏览随包创作资料
            </a>
          </div>
          <a className="os-button os-button--ghost back-link" href={backHref} data-testid="back-to-workbench">
            返回工作台
          </a>
        </div>
        <PopostPageMeta detail={detail} project={project} />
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
