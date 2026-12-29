import { redirect } from 'next/navigation.js'
import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from './api-base.ts'
import { buildShellNavigation, workbenchNavigationKey } from './shell-navigation.ts'
import { loadWorkbenchContext } from './workbench-access.ts'
import type { ProjectSummary, WorkbenchDetail, WorkspaceEntry, WorkbenchEntry } from './workbench-model.ts'

type ProjectRoute = { workbench: string; projectId: string }

export type ProjectPageProps = {
  params: Promise<ProjectRoute>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

export type ProjectPageContext = {
  detail: WorkbenchDetail
  project: Pick<ProjectSummary, 'id' | 'name' | 'canWrite' | 'version'>
  activeKey: string
  navigation: ReturnType<typeof buildShellNavigation>
}

type ProjectPageResult =
  | { kind: 'denied' }
  | { kind: 'unavailable'; source: 'configuration' | 'service'; message: string }
  | { kind: 'ready'; context: ProjectPageContext }

function matchesGrant(grant: WorkbenchEntry, detail: WorkbenchDetail) {
  return (
    grant.entitlementId === detail.entitlementId &&
    grant.role === detail.role &&
    grant.canWrite === detail.canWrite &&
    grant.canConfigure === detail.canConfigure &&
    grant.canManageMembers === detail.canManageMembers
  )
}

function matchesProject(grant: WorkbenchEntry, project: ProjectSummary) {
  const listed = grant.projects.find((item) => item.id === project.id)
  if (!listed || listed.version !== project.version || listed.canWrite !== project.canWrite) return false
  return !project.canWrite || (grant.canWrite && grant.role !== 'viewer')
}

function authorizedProject(selected: WorkspaceEntry, detail: WorkbenchDetail, route: ProjectRoute) {
  if (detail.workbench !== route.workbench || selected.id !== detail.workspace.id) return
  const grant = selected.workbenches.find((item) => item.workbench === route.workbench)
  if (!grant || !matchesGrant(grant, detail)) return
  const project = detail.projects.find((item) => item.id === route.projectId)
  return project && matchesProject(grant, project) ? project : undefined
}

type ProjectScope = WorkbenchDetail['workbench'] | 'any' | 'video'

function allows(scope: ProjectScope, bench: WorkbenchDetail['workbench']) {
  if (scope === 'video') return bench === 'cy' || bench === 'ic'
  return scope === 'any' || scope === bench
}

export async function requireProjectSession() {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  return { cookie, baseUrl: resolveBusinessApiBase() }
}

export async function loadProjectPage(
  params: ProjectRoute,
  workspaceId: string | string[] | undefined,
  scope: ProjectScope,
) {
  return loadProjectForSession(await requireProjectSession(), params, workspaceId, scope)
}

export async function loadProjectForSession(
  { cookie, baseUrl }: Awaited<ReturnType<typeof requireProjectSession>>,
  params: ProjectRoute,
  workspaceId: string | string[] | undefined,
  scope: ProjectScope,
): Promise<ProjectPageResult> {
  if (!baseUrl)
    return { kind: 'unavailable', source: 'configuration', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchContext(
    baseUrl,
    cookie,
    params.workbench,
    typeof workspaceId === 'string' ? workspaceId : undefined,
  )
  if (access.kind === 'redirect') redirect(access.to)
  if (access.kind === 'unavailable') return { ...access, source: 'service' }
  if (access.kind === 'denied') return access
  const detail = access.data
  if (!allows(scope, detail.workbench)) return { kind: 'denied' }
  const project = authorizedProject(access.selected, detail, params)
  if (!project) return { kind: 'denied' }
  return {
    kind: 'ready',
    context: {
      activeKey: workbenchNavigationKey(detail.workspace.id, detail.workbench),
      detail,
      project: { id: project.id, name: project.name, canWrite: project.canWrite, version: project.version },
      navigation: buildShellNavigation(access.workspaces),
    },
  }
}
