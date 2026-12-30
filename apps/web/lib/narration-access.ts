import { asRecord, readJsonRecord } from './identity-client.ts'
import { sha256HexOf } from './upload-stream.ts'

export type AccessLoss = 'expired' | 'denied' | 'changed'

function listVerifier(check: () => Promise<void>) {
  // 同一次加载并行读取任务和回收站。等这批响应全部到达再查账号，不跨批缓存。
  let lists: { reads: Promise<unknown>[]; verified: Promise<void> } | undefined
  return function verifyLists(read: Promise<unknown>) {
    if (!lists) {
      const reads: Promise<unknown>[] = []
      const verified = Promise.resolve().then(async () => {
        lists = undefined
        await Promise.allSettled(reads)
        await check()
      })
      lists = { reads, verified }
    }
    lists.reads.push(read)
    return lists.verified
  }
}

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
    actorFingerprint,
    verifyLists: listVerifier(async () => {
      if (active) await check()
    }),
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
let managedPage = false

// 已接管的浏览器页面不能在解绑后回退到旧的无会话调用。
export function narrationSession(projectPath: string) {
  const access = mounted.get(projectPath)
  if (!access && managedPage) throw new Error('当前项目会话已结束')
  access?.ensureActive()
  return access
}

export function captureNarrationAccess(projectPath: string) {
  const access = mounted.get(projectPath)
  return () => {
    if (narrationSession(projectPath) !== access) throw new Error('当前项目会话已结束')
  }
}

export function bindNarrationAccess(projectPath: string, access: Access) {
  if (typeof window !== 'undefined') managedPage = true
  mounted.get(projectPath)?.close()
  mounted.set(projectPath, access)
  return () => {
    access.close()
    if (mounted.get(projectPath) === access) mounted.delete(projectPath)
  }
}

export function narrationPresetAccess(projectPath: string) {
  const access = mounted.get(projectPath)
  if (!access) throw new Error('当前项目会话已结束')
  access.ensureActive()
  return { ...access, verify: () => access.checkProject(projectPath) }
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
async function checkFailure(access: Access, snapshot: boolean, error: unknown, lists?: Promise<void>) {
  const failure = failureOf(error)
  if (failure?.status === 401) return access.stop('expired')
  if (failure?.status === 403 && (snapshot || projectDenials.has(failure.code))) return access.stop('denied')
  if (snapshot) await (lists ?? access.check())
}

function requestPolicy(path: string, method: string) {
  const write = method !== 'GET'
  const exporting = !write && /\/jm\/tasks\/[^/?]+\/edit-script$/u.test(path)
  const snapshot = exporting || (!write && /\/jm\/tasks(?:\/[^/?]+(?:\/(?:budget|draft))?)?$/u.test(path))
  return {
    snapshot,
    lists: !write && /\/jm\/tasks(?:\/trash)?$/u.test(path),
    verifyBefore: write || exporting,
    verifyAfter: write || snapshot,
  }
}

async function verifiedResponse<T>(
  access: Access,
  policy: ReturnType<typeof requestPolicy>,
  lists: Promise<void> | undefined,
  response: Promise<T>,
) {
  const result = await response.catch(async (error: unknown) => {
    await checkFailure(access, policy.snapshot, error, lists)
    throw error
  })
  if (policy.verifyAfter) await (lists ?? access.check())
  access.ensureActive()
  return result
}

export async function withNarrationAccess<T>(
  path: string,
  method: string,
  send: () => Promise<T>,
): Promise<T> {
  const access = accessForRequest(path)
  if (!access) return send()
  access.ensureActive()
  const policy = requestPolicy(path, method)
  if (policy.verifyBefore) {
    await access.check()
    access.ensureActive()
  }
  const response = send()
  const lists = policy.lists ? access.verifyLists(response) : undefined
  return verifiedResponse(access, policy, lists, response)
}
