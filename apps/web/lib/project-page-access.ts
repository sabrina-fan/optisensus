import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from './api-base.ts'
import { buildShellNavigation } from './shell-navigation.ts'
import { loadWorkbenchContext, type WorkbenchDetailResult } from './workbench-access.ts'
import type { ProjectSummary, WorkbenchDetail } from './workbench-model.ts'

type ProjectRoute = { workbench: string; projectId: string }

export type ProjectPageProps = {
  params: Promise<ProjectRoute>
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

export type ProjectPageContext = {
  detail: WorkbenchDetail
  project: Pick<ProjectSummary, 'id' | 'name' | 'canWrite'>
  navigation: ReturnType<typeof buildShellNavigation>
}

type ProjectPageResult =
  | Exclude<WorkbenchDetailResult, { kind: 'data' }>
  | ({ kind: 'ready' } & ProjectPageContext)

export async function loadProjectPage(
  params: ProjectRoute,
  workspaceId: string | string[] | undefined,
  scope: 'cy' | 'any',
): Promise<ProjectPageResult> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return { kind: 'redirect', to: '/login' }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return { kind: 'unavailable', message: '业务服务配置错误，请稍后重试' }
  const access = await loadWorkbenchContext(
    baseUrl,
    cookie,
    params.workbench,
    typeof workspaceId === 'string' ? workspaceId : undefined,
  )
  if (access.kind !== 'data') return access
  const detail = access.data
  if (
    (scope !== 'any' && detail.workbench !== scope) ||
    detail.workbench !== params.workbench ||
    detail.workspace.id !== access.selected.id
  ) {
    return { kind: 'denied' }
  }
  const grant = access.selected.workbenches.find((item) => item.workbench === detail.workbench)
  if (!grant || grant.entitlementId !== detail.entitlementId) return { kind: 'denied' }
  const project = detail.projects.find((item) => item.id === params.projectId)
  if (!project) return { kind: 'denied' }
  return {
    kind: 'ready',
    detail,
    project: { id: project.id, name: project.name, canWrite: project.canWrite },
    navigation: buildShellNavigation(access.workspaces),
  }
}
