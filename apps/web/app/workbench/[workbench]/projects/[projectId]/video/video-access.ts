import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'

export type VideoScope = {
  workspaceId: string
  workbench: string
  projectId: string
  role: string
  entitlementId: string
  canWrite: boolean
}

function matchesProject(
  detail: Record<string, unknown> | undefined,
  { workspaceId, workbench, entitlementId, projectId, canWrite }: Omit<VideoScope, 'role'>,
) {
  if (
    detail?.status !== 'ok' ||
    asRecord(detail.workspace)?.id !== workspaceId ||
    detail.workbench !== workbench ||
    detail.entitlementId !== entitlementId ||
    !Array.isArray(detail.projects)
  )
    return false
  if (canWrite && detail.canWrite !== true) return false
  return detail.projects.some((item) => {
    const project = asRecord(item)
    return project?.id === projectId && project.canWrite === canWrite
  })
}

export async function checkVideoProject(
  { workspaceId, workbench, entitlementId, projectId, canWrite, role }: VideoScope,
  signal: AbortSignal,
): Promise<'offline' | 'active' | 'changed'> {
  const path =
    '/api/workbench/workspaces/' + encodeURIComponent(workspaceId) + '/workbenches/' + workbench + '/projects'
  const response = await fetch(path, { cache: 'no-store', redirect: 'error', signal })
  if (response.status >= 500) return 'offline'
  const detail = response.ok ? await readJsonRecord(response) : undefined
  return detail?.role === role &&
    matchesProject(detail, { workspaceId, workbench, entitlementId, projectId, canWrite })
    ? 'active'
    : 'changed'
}
