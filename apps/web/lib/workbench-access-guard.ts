import { asRecord, readJsonRecord } from './identity-client.ts'
import { sha256HexOf } from './upload-stream.ts'
import type { WorkbenchDetail } from './workbench-model.ts'
import { recordWorkbenchReview } from './workbench-review.ts'
import { snapshotLoss } from './workbench-access-snapshot.ts'
import { readSession, readWorkbenchDetail, workbenchProjectsPath } from './workspace-client.ts'

export type AccessLoss = 'expired' | 'denied' | 'changed' | 'permissions' | 'unavailable'
type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
type StopAccess = (reason: AccessLoss) => void

type AccessChecker = {
  check: () => Promise<AccessLoss | null>
  wake: () => void
  observe: (response: Response, path: string, method: string) => Promise<void>
}
type GuardState = { stopped: boolean; revision: number; reviewing: number }
type FetchContext = { fetch: Fetch; detail: WorkbenchDetail; checker: AccessChecker; state: GuardState }
type ObserveContext = { actor: string; detail: WorkbenchDetail; detailRequest: string; stop: StopAccess }

function within(path: string, base: string) {
  return path === base || path.startsWith(base + '/')
}

function relevantPath(path: string, detail: WorkbenchDetail) {
  if (path === '/api/workbench' || path === '/api/workbench/workbenches') return true
  const workbenchBase =
    '/api/workbench/workspaces/' +
    encodeURIComponent(detail.workspace.id) +
    '/workbenches/' +
    encodeURIComponent(detail.workbench)
  if (within(path, workbenchBase)) return true
  if (detail.workbench !== 'ic') return false
  return within(path, '/api/ic/canvas/' + encodeURIComponent(detail.workspace.id))
}

function pathOf(input: RequestInfo | URL) {
  try {
    const raw = input instanceof Request ? input.url : String(input)
    const url = new URL(raw, window.location.origin)
    return url.origin === window.location.origin ? url.pathname : undefined
  } catch {
    return undefined
  }
}

function methodOf(input: RequestInfo | URL, init: RequestInit | undefined) {
  return (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
}

function cancelled() {
  return new DOMException('工作台访问已变化，请重新检查权限。', 'AbortError')
}

function statusLoss(status: number, detail = false): AccessLoss | undefined {
  if (status === 401) return 'expired'
  if (status === 403) return 'denied'
  if (detail && (status === 400 || status === 404)) return 'denied'
  return undefined
}

async function readUserFingerprint(response: Response) {
  const payload = await readJsonRecord(response)
  if (payload?.status !== 'ok') return undefined
  const id = asRecord(payload.user)?.id
  if (typeof id !== 'string' || id.length === 0) return undefined
  return sha256HexOf(new TextEncoder().encode(id))
}

async function verifySession(nativeFetch: Fetch, actor: string): Promise<AccessLoss | null> {
  try {
    const response = await readSession(undefined, nativeFetch)
    const loss = statusLoss(response.status)
    if (loss) return loss
    if (!response.ok) return 'unavailable'
    const fingerprint = await readUserFingerprint(response)
    if (!fingerprint) return 'unavailable'
    return fingerprint === actor ? null : 'changed'
  } catch {
    return 'unavailable'
  }
}

async function verifyScope(nativeFetch: Fetch, detail: WorkbenchDetail): Promise<AccessLoss | null> {
  try {
    const response = await readWorkbenchDetail(detail.workspace.id, detail.workbench, undefined, nativeFetch)
    const loss = statusLoss(response.status, true)
    if (loss) return loss
    if (!response.ok) return 'unavailable'
    return snapshotLoss(await readJsonRecord(response), detail)
  } catch {
    return 'unavailable'
  }
}

async function inspectSessionResponse(response: Response, actor: string, stop: StopAccess) {
  const fingerprint = await readUserFingerprint(response.clone())
  if (!fingerprint) stop('unavailable')
  else if (fingerprint !== actor) stop('changed')
}

async function inspectDetailResponse(response: Response, detail: WorkbenchDetail, stop: StopAccess) {
  const reason = snapshotLoss(await readJsonRecord(response.clone()), detail)
  if (reason) stop(reason)
}

async function observeResponse(
  response: Response,
  path: string,
  method: string,
  { actor, detail, detailRequest, stop }: ObserveContext,
  review: (response: Response) => Promise<void>,
) {
  const authoritative = method === 'GET' && (path === '/api/workbench' || path === detailRequest)
  if (response.status === 403 && !authoritative) return review(response)
  const loss = statusLoss(response.status, path === detailRequest)
  if (loss) {
    stop(loss)
    return
  }
  if (method !== 'GET' || !response.ok) return
  if (path === '/api/workbench') {
    void inspectSessionResponse(response, actor, stop).catch(() => stop('unavailable'))
    return
  }
  if (path === detailRequest) {
    void inspectDetailResponse(response, detail, stop).catch(() => stop('unavailable'))
  }
}

function createAccessChecker(
  nativeFetch: Fetch,
  actor: string,
  detail: WorkbenchDetail,
  stop: StopAccess,
  state: GuardState,
): AccessChecker {
  const detailRequest = workbenchProjectsPath(detail.workspace.id, detail.workbench)
  let pending: Promise<AccessLoss | null> | undefined
  const check = () => {
    if (pending) return pending
    const current: Promise<AccessLoss | null> = verifySession(nativeFetch, actor)
      .then((loss) => {
        if (loss || state.stopped || pending !== current) return loss
        return verifyScope(nativeFetch, detail)
      })
      .then((reason) => {
        if (reason && pending === current) stop(reason)
        return reason
      })
      .finally(() => {
        if (pending === current) pending = undefined
      })
    pending = current
    return current
  }
  // 立即拦住唤醒前的写入，同步到达的唤醒事件和新写入共用一次新核验。
  const wake = () => {
    if (state.stopped) return
    state.revision++
    pending = undefined
    queueMicrotask(() => {
      if (!state.stopped) void check()
    })
  }
  // 单项资料、角色和项目拒绝不能证明整台失权。旧的写前检查不能跨过这次拒绝。
  async function review(response: Response) {
    state.revision++
    if (!state.reviewing) pending = undefined
    state.reviewing++
    try {
      const body = await readJsonRecord(response.clone())
      if (body?.code === 'WORKBENCH_FORBIDDEN') stop('denied')
      else if (!state.stopped) {
        const revision = state.revision
        const current = () => !state.stopped && revision === state.revision
        if ((await check()) === null && current()) recordWorkbenchReview(response, { actor, detail, current })
      }
    } catch {
      stop('unavailable')
    } finally {
      state.reviewing--
    }
  }
  const observe = (response: Response, path: string, method: string) =>
    observeResponse(response, path, method, { actor, detail, detailRequest, stop }, review)
  return { check, wake, observe }
}

async function guardFetch(input: RequestInfo | URL, init: RequestInit | undefined, context: FetchContext) {
  const { fetch: nativeFetch, detail, checker, state } = context
  const path = pathOf(input)
  if (!path || !relevantPath(path, detail)) return nativeFetch(input, init)
  if (state.stopped) throw cancelled()
  const method = methodOf(input, init)
  if (method !== 'GET' && method !== 'HEAD') {
    if (state.reviewing) throw cancelled()
    const revision = state.revision
    const reason = await checker.check()
    if (reason || state.stopped || revision !== state.revision) throw cancelled()
  }
  const response = await nativeFetch(input, init)
  await checker.observe(response, path, method)
  return response
}

export function installAccessGuard(
  nativeFetch: Fetch,
  actor: string,
  detail: WorkbenchDetail,
  onLoss: StopAccess,
) {
  const state: GuardState = { stopped: false, revision: 0, reviewing: 0 }
  const stop = (reason: AccessLoss) => {
    if (state.stopped) return
    state.stopped = true
    onLoss(reason)
  }
  const checker = createAccessChecker(nativeFetch, actor, detail, stop, state)
  const context: FetchContext = { fetch: nativeFetch, detail, checker, state }
  const guarded: Fetch = (input, init) => guardFetch(input, init, context)
  window.fetch = guarded
  const recheck = checker.wake
  const onVisibility = () => {
    if (document.visibilityState === 'visible') recheck()
  }
  window.addEventListener('focus', recheck)
  window.addEventListener('pageshow', recheck)
  document.addEventListener('visibilitychange', onVisibility)
  void checker.check()
  return () => {
    state.stopped = true
    window.removeEventListener('focus', recheck)
    window.removeEventListener('pageshow', recheck)
    document.removeEventListener('visibilitychange', onVisibility)
    if (window.fetch === guarded) window.fetch = nativeFetch
  }
}
