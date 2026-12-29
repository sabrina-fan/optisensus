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
  async function snapshot(path: string) {
    ensureActive()
    const response = await fetch(path, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401) stop('expired')
    if (response.status === 403) stop('denied')
    ensureActive()
    return response
  }
  async function check() {
    const response = await snapshot('/api/workbench')
    const current = asRecord((await readJsonRecord(response))?.user)?.id
    if (!response.ok || typeof current !== 'string' || !current)
      throw new Error('暂时无法核对账号，请稍后重试')
    if (sha256HexOf(new TextEncoder().encode(current)) !== actorFingerprint) stop('changed')
    ensureActive()
  }
  let checking: Promise<void> | undefined
  function checkProject(project: string) {
    ensureActive()
    // 并发目录请求可能一起被拒绝。只合并在途核验，不缓存授权结果。
    checking ??= verifyProject(project).finally(() => {
      checking = undefined
    })
    return checking
  }
  async function verifyProject(project: string) {
    const response = await snapshot(project + '/tasks')
    const payload = await readJsonRecord(response)
    await check()
    if (!response.ok || payload?.status !== 'ok' || !Array.isArray(payload.tasks))
      throw new Error('暂时无法核对项目访问权限，请稍后重试')
  }
  return {
    checkProject,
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

// 资料 URL 只含工作空间。发起操作时绑定当前制作台，迟到回执不能重新查找新会话。
export function narrationPresetAccess(workspaceId: string) {
  const prefix = '/api/workbench/workspaces/' + encodeURIComponent(workspaceId) + '/workbenches/jm/projects/'
  for (const [project, access] of mounted) {
    if (project.startsWith(prefix))
      return {
        ...access,
        verify: () => access.checkProject(project),
      }
  }
  return undefined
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
