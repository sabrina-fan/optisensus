import { redirect } from 'next/navigation.js'
import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from './api-base.ts'
import { buildShellNavigation, workbenchNavigationKey } from './shell-navigation.ts'
import { loadWorkbenchContext, type WorkbenchDetailResult } from './workbench-access.ts'
import type { ProjectSummary, WorkbenchDetail, WorkspaceEntry } from './workbench-model.ts'

type ProjectRoute = { workbench: string; projectId: string }

export type ProjectPageProps = {
  params: Promise<ProjectRoute>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

export type ProjectPageContext = {
  detail: WorkbenchDetail
  project: Pick<ProjectSummary, 'id' | 'name' | 'canWrite'>
  activeKey: string
  navigation: ReturnType<typeof buildShellNavigation>
}

type ProjectPageResult =
  | Exclude<WorkbenchDetailResult, { kind: 'data' | 'redirect' }>
  | { kind: 'ready'; context: ProjectPageContext }

function matchesGrant(selected: WorkspaceEntry, detail: WorkbenchDetail, workbench: string) {
  const grant = selected.workbenches.find((item) => item.workbench === detail.workbench)
  return (
    detail.workbench === workbench &&
    selected.id === detail.workspace.id &&
    grant !== undefined &&
    grant.entitlementId === detail.entitlementId
  )
}

export async function loadProjectPage(
  params: ProjectRoute,
  workspaceId: string | string[] | undefined,
  scope: 'cy' | 'any',
): Promise<ProjectPageResult> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchContext(
    baseUrl,
    cookie,
    params.workbench,
    typeof workspaceId === 'string' ? workspaceId : undefined,
  )
  if (access.kind === 'redirect') redirect(access.to)
  if (access.kind !== 'data') return access
  const detail = access.data
  if (
    (scope !== 'any' && detail.workbench !== scope) ||
    !matchesGrant(access.selected, detail, params.workbench)
  ) {
    return { kind: 'denied' }
  }
  const project = detail.projects.find((item) => item.id === params.projectId)
  if (!project) return { kind: 'denied' }
  return {
    kind: 'ready',
    context: {
      activeKey: workbenchNavigationKey(detail.workspace.id, detail.workbench),
      detail,
      project: { id: project.id, name: project.name, canWrite: project.canWrite },
      navigation: buildShellNavigation(access.workspaces),
    },
  }
}
