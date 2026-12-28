import { createHash } from 'node:crypto'
import { JmMoney } from './JmMoney.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { permissionLabel, roleLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import studio from './studio.module.css'
import { NarrationWorkspace } from './NarrationWorkspace.tsx'
import { DeliveryPanel } from '../../../../DeliveryPanel.tsx'
import { DraftPanel } from '../../../../draft/DraftPanel.tsx'

export const metadata: Metadata = {
  title: '即梦口播任务 · Optisensus',
  description: '按平台身份查看授权视频生成模型、预算与撤权状态，建立、保存并重开可编辑的口播任务草稿。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

type PageQuery = { workspaceId?: string | string[] | undefined }

type LoadedNarrationPage =
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'denied' }
  | {
      kind: 'ready'
      sessionKey: string
      detail: WorkbenchDetail
      project: { id: string; name: string; canWrite: boolean }
      navigation: ReturnType<typeof buildShellNavigation>
    }

function queryString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

async function loadJmAccess(
  baseUrl: string,
  cookie: string,
  workbench: string,
  workspaceId: string | undefined,
) {
  const access = await loadWorkbenchAccess(baseUrl, cookie, workbench, workspaceId)
  if (access.kind !== 'data') return access
  return access.data.workbench === 'jm' ? access : ({ kind: 'denied' } as const)
}

async function resolveNarrationPage(
  params: { workbench: string; projectId: string },
  query: PageQuery,
): Promise<LoadedNarrationPage> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadJmAccess(baseUrl, cookie, params.workbench, queryString(query.workspaceId))
  if (access.kind === 'redirect' || access.kind === 'unavailable' || access.kind === 'denied') return access
  const project = access.data.projects.find((entry) => entry.id === params.projectId)
  if (!project) return { kind: 'denied' }
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') return listed
  const navigation = listed.kind === 'data' ? buildShellNavigation(listed.data) : []
  return {
    kind: 'ready',
    sessionKey: createHash('sha256')
      .update(JSON.stringify(['jm', cookie, access.data.workspace.id, params.projectId]))
      .digest('hex'),
    detail: access.data,
    project: { id: project.id, name: project.name, canWrite: project.canWrite },
    navigation,
  }
}

export default async function NarrationPage({ params, searchParams }: PageProps) {
  const loaded = await resolveNarrationPage(await params, await searchParams)
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <NarrationDenied />
  if (loaded.kind === 'unavailable') return <NarrationUnavailable message={loaded.message} />
  return (
    <NarrationPageView
      key={loaded.sessionKey}
      detail={loaded.detail}
      project={loaded.project}
      navigation={loaded.navigation}
    />
  )
}

function NarrationDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="narration-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="narration-denied"
          eyebrow="JM · 即梦自动生成工作台"
          title="无权访问该项目的口播任务"
          description="项目不存在，或当前账号未被授予该即梦项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function NarrationUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="narration-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="narration-unavailable"
          eyebrow="JM · 即梦自动生成工作台"
          title="口播任务暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function NarrationPageMeta({
  detail,
  project,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
}) {
  return (
    <dl className={studio.metadata}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="narration-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="narration-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>成员角色</dt>
        <dd data-testid="narration-role" data-role={detail.role}>
          {roleLabel(detail)}
        </dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="narration-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function NarrationPageHeader({
  detail,
  project,
  query,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  query: string
}) {
  return (
    <header className={studio.header}>
      <div>
        <NarrationPageMeta detail={detail} project={project} />
      </div>
      <div className={studio.links}>
        <a
          className="os-button os-button--ghost"
          href={`/workbench/jm/projects/${project.id}/workflows?workspaceId=${query}`}
          data-testid="narration-workflow-link"
        >
          创作工作流
        </a>
        <a
          className="os-button os-button--ghost back-link"
          href={`/workbench/jm?workspaceId=${query}`}
          data-testid="back-to-workbench"
        >
          返回工作台
        </a>
      </div>
    </header>
  )
}

function NarrationPanels({ detail }: { detail: WorkbenchDetail }) {
  return (
    <>
      <details className="os-card workbench-card" data-testid="narration-delivery-section">
        <summary>作品交付归档</summary>
        <DeliveryPanel detail={detail} />
      </details>
      <details className="os-card workbench-card" data-testid="narration-drafts-section">
        <summary>离线草稿与恢复</summary>
        <DraftPanel detail={detail} />
      </details>
    </>
  )
}

function NarrationPageView({
  detail,
  project,
  navigation,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  navigation: ReturnType<typeof buildShellNavigation>
}) {
  const query = encodeURIComponent(detail.workspace.id)
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(detail.workspace.id, 'jm')}>
      <section
        className={studio.studio}
        data-testid="narration-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench="jm"
        data-role={detail.role}
        data-can-write={String(project.canWrite)}
      >
        <JmMoney cny={process.env.OPTISENSUS_JM_BUDGET_PROTOCOL !== 'legacy'}>
          <NarrationWorkspace
            key={JSON.stringify([detail.workspace.id, project.id])}
            workspaceId={detail.workspace.id}
            projectId={project.id}
            canWrite={project.canWrite}
          >
            <NarrationPageHeader detail={detail} project={project} query={query} />
          </NarrationWorkspace>
        </JmMoney>
        <NarrationPanels detail={detail} />
      </section>
    </WorkbenchShell>
  )
}
