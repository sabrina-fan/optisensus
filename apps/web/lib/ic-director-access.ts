import { asRecord } from './canvas-archive-wire.ts'
import { resolveBusinessApiBase } from './api-base.ts'
import { loadWorkspaceList } from './workbench-access.ts'
export function validDirectorId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_:-][a-zA-Z0-9._:-]{0,127}$/u.test(id)
}
export async function canRenderActor(cookie: string, workspace: string, canvas: string) {
  const base = resolveBusinessApiBase()
  if (!base) throw new Error()
  const list = await loadWorkspaceList(base, cookie)
  if (list.kind === 'unavailable') throw new Error()
  if (list.kind !== 'data') return false
  const space = list.data.find((w) => w.id === workspace)
  if (!space?.workbenches.some((entry) => entry.workbench === 'ic' && entry.canWrite)) return false
  return activeCanvas(base, cookie, workspace, canvas)
}
async function activeCanvas(base: string, cookie: string, workspace: string, canvas: string) {
  const result = await fetch(
    base + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases/' + canvas,
    {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    },
  )
  if (result.status >= 500) throw new Error()
  if (!result.ok) return false
  const data = asRecord(await result.json())
  const project = asRecord(data?.canvas)
  return project?.id === canvas && project.status === 'active'
}

export async function directorLabUser(cookie: string) {
  const base = resolveBusinessApiBase()
  if (!base) return
  const response = await fetch(base + '/api/auth/get-session', {
    headers: { cookie },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return
  const session = asRecord(await response.json())
  const user = asRecord(session?.user)
  return typeof user?.id === 'string' ? user.id : undefined
}
