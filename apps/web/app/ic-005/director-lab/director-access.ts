import { asRecord, requestJson } from '../../../lib/canvas-archive-wire.ts'

export async function directorUser() {
  const response = await fetch('/api/auth/get-session', {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(6000),
  })
  if (response.status === 401) return null
  // 无会话时 auth 返回空 JSON，经代理可能是 502。仅接受受保护入口明确的 401。
  if (response.status === 502) {
    const access = await fetch('/api/workbench/workbenches', {
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    })
    if (access.status === 401) return null
  }
  if (!response.ok) throw new Error('无法确认当前账号，请联网重试')
  const session: unknown = await response.json()
  const id = asRecord(asRecord(session)?.user)?.id
  return typeof id === 'string' ? id : null
}

export async function checkWriter(workspaceId: string) {
  const reply = await requestJson('/api/workbench/workbenches', { signal: AbortSignal.timeout(6000) })
  if (!reply.ok) {
    if ([401, 403].includes(reply.error.status)) return null
    throw new Error('暂时无法核对导演台权限')
  }
  const spaces = reply.payload.workspaces
  const space = Array.isArray(spaces) && spaces.map(asRecord).find((w) => w?.id === workspaceId)
  const entries = space && space.workbenches
  if (
    !Array.isArray(entries) ||
    !entries.map(asRecord).some((e) => e?.workbench === 'ic' && e.canWrite === true)
  )
    return null
  return directorUser()
}
