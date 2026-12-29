import { asRecord } from './canvas-archive-wire.ts'
import { resolveBusinessApiBase } from './api-base.ts'
import { loadWorkspaceList } from './workbench-access.ts'

export type DirectorAccess =
  | { kind: 'allowed' }
  | { kind: 'login' }
  | { kind: 'change-password' }
  | { kind: 'denied' }
  | { kind: 'unavailable' }

export function validDirectorId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_:-][a-zA-Z0-9._:-]{0,127}$/u.test(id)
}

async function forbiddenAccess(result: Response): Promise<DirectorAccess> {
  const payload: unknown = await result.json().catch(() => undefined)
  return asRecord(payload)?.code === 'PASSWORD_CHANGE_REQUIRED'
    ? { kind: 'change-password' }
    : { kind: 'denied' }
}

async function activeCanvasSuccess(result: Response, canvas: string): Promise<DirectorAccess> {
  try {
    const data = asRecord(await result.json())
    const project = asRecord(data?.canvas)
    return project?.id === canvas && project.status === 'active' ? { kind: 'allowed' } : { kind: 'denied' }
  } catch {
    return { kind: 'unavailable' }
  }
}

async function activeCanvas(
  base: string,
  cookie: string,
  workspace: string,
  canvas: string,
): Promise<DirectorAccess> {
  let result: Response
  try {
    result = await fetch(
      base + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases/' + canvas,
      {
        headers: { cookie },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      },
    )
  } catch {
    return { kind: 'unavailable' }
  }
  if (result.status >= 500) return { kind: 'unavailable' }
  if (result.status === 401) return { kind: 'login' }
  if (result.status === 403) return forbiddenAccess(result)
  if (!result.ok) return { kind: 'denied' }
  return activeCanvasSuccess(result, canvas)
}

export async function directorAccess(
  cookie: string,
  workspace: string,
  canvas: string,
): Promise<DirectorAccess> {
  const base = resolveBusinessApiBase()
  if (!base) return { kind: 'unavailable' }
  const list = await loadWorkspaceList(base, cookie)
  if (list.kind === 'unavailable') return { kind: 'unavailable' }
  if (list.kind === 'redirect') {
    return list.to === '/change-password' ? { kind: 'change-password' } : { kind: 'login' }
  }
  if (list.kind !== 'data') return { kind: 'denied' }
  const space = list.data.find((w) => w.id === workspace)
  if (!space?.workbenches.some((entry) => entry.workbench === 'ic' && entry.canWrite)) {
    return { kind: 'denied' }
  }
  return activeCanvas(base, cookie, workspace, canvas)
}

export async function canRenderActor(cookie: string, workspace: string, canvas: string) {
  const access = await directorAccess(cookie, workspace, canvas)
  if (access.kind === 'unavailable') throw new Error()
  return access.kind === 'allowed'
}

export type DirectorSession = { kind: 'ok'; userId: string } | { kind: 'login' } | { kind: 'unavailable' }

export async function directorSession(cookie: string): Promise<DirectorSession> {
  const base = resolveBusinessApiBase()
  if (!base) return { kind: 'unavailable' }
  let response: Response
  try {
    response = await fetch(base + '/api/auth/get-session', {
      headers: { cookie },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    return { kind: 'unavailable' }
  }
  if (response.status === 401) return { kind: 'login' }
  if (!response.ok) return { kind: 'unavailable' }
  try {
    const session = asRecord(await response.json())
    const user = asRecord(session?.user)
    return typeof user?.id === 'string' ? { kind: 'ok', userId: user.id } : { kind: 'login' }
  } catch {
    return { kind: 'unavailable' }
  }
}

export async function directorLabUser(cookie: string) {
  const session = await directorSession(cookie).catch(() => ({ kind: 'unavailable' as const }))
  return session.kind === 'ok' ? session.userId : undefined
}
