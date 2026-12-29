import { asRecord, readJsonRecord } from './identity-client.ts'
import { sha256HexOf } from './upload-stream.ts'

export type AccessLoss = 'expired' | 'denied' | 'changed'

// 请求发出时绑定本次项目实例，卸载后迟到的回执不能影响新实例。
export function narrationAccess(actorFingerprint: string, onLoss: (reason: AccessLoss) => void) {
  let active = true
  function stop(reason: AccessLoss) {
    if (active) onLoss(reason)
    active = false
  }
  function ensureActive() {
    if (!active) throw new Error('当前项目会话已结束')
  }
  async function check() {
    ensureActive()
    const response = await fetch('/api/workbench', {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401) stop('expired')
    if (response.status === 403) stop('denied')
    ensureActive()
    const current = asRecord((await readJsonRecord(response))?.user)?.id
    if (!response.ok || typeof current !== 'string' || !current)
      throw new Error('暂时无法核对账号，请稍后重试')
    if (sha256HexOf(new TextEncoder().encode(current)) !== actorFingerprint) stop('changed')
    ensureActive()
  }
  return {
    check,
    stop,
    ensureActive,
    close() {
      active = false
    },
  }
}

type Access = ReturnType<typeof narrationAccess>
const mounted = new Map<string, Access>()

export function bindNarrationAccess(projectPath: string, access: Access) {
  mounted.set(projectPath, access)
  return () => {
    access.close()
    if (mounted.get(projectPath) === access) mounted.delete(projectPath)
  }
}

function accessForRequest(path: string) {
  let workspaceAccess: Access | undefined
  for (const [project, access] of mounted) {
    if (path.startsWith(project + '/')) return access
    if (path.startsWith(project.slice(0, project.lastIndexOf('/projects/')) + '/jm/'))
      workspaceAccess = access
  }
  return workspaceAccess
}

export class NarrationClientError extends Error {
  override readonly name = 'NarrationClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

const projectDenials = new Set(['WORKBENCH_FORBIDDEN', 'PROJECT_FORBIDDEN', 'JM_WORKBENCH_FORBIDDEN'])

function failureOf(error: unknown) {
  if (typeof error !== 'object' || error === null) return null
  const record = error as Record<string, unknown>
  const status = record.status
  const code = record.code
  return typeof status === 'number' && typeof code === 'string' ? { status, code } : null
}

// 模型、素材等单项授权失败沿用原操作提示，不能误判为项目撤权。
async function checkFailure(access: Access, snapshot: boolean, error: unknown) {
  const failure = failureOf(error)
  if (failure?.status === 401) return access.stop('expired')
  if (failure?.status === 403 && (snapshot || projectDenials.has(failure.code))) return access.stop('denied')
  if (snapshot) await access.check()
}

export async function withNarrationAccess<T>(
  path: string,
  method: string,
  send: () => Promise<T>,
): Promise<T> {
  const access = accessForRequest(path)
  if (!access) return send()
  access.ensureActive()
  const write = method !== 'GET'
  const snapshot = !write && /\/jm\/tasks(?:\/[^/?]+(?:\/(?:budget|draft))?)?$/u.test(path)
  if (write) await access.check()
  const result = await send().catch(async (error: unknown) => {
    await checkFailure(access, snapshot, error)
    throw error
  })
  if (snapshot || write) await access.check()
  access.ensureActive()
  return result
}
