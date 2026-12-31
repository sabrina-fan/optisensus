import { installAccessGuard, type AccessLoss } from '../workbench-access-guard.ts'
import { snapshotLoss } from '../workbench-access-snapshot.ts'
import { asRecord, readJsonRecord } from '../identity-client.ts'
import { openNarrationSession } from '../narration-api.ts'
import { sha256HexOf } from '../upload-stream.ts'
import type { WorkbenchDetail } from '../workbench-model.ts'
import { readSession, readWorkbenchDetail } from '../workspace-client.ts'

type HostOptions = {
  actor: string
  detail: WorkbenchDetail
  projectId: string
  clear: () => void
  onLoss: (reason: AccessLoss) => void
}

type HostPage = Window & { [owner]?: () => void }
type Pending = Map<unknown, () => void>
type HostRun = <T>(
  read: (signal: AbortSignal) => Promise<T>,
  render: (value: T) => void,
  target?: unknown,
) => Promise<void>

type RunOptions = {
  actor: string
  detail: WorkbenchDetail
  signal: AbortSignal
  pending: Pending
  isActive: () => boolean
  release: () => void
  stop: (reason: AccessLoss) => void
  session: () => ReturnType<typeof openNarrationSession> | undefined
}

// 仅供独立页面。所有入口共享同一个 window.fetch 和口播项目绑定。
const owner = Symbol.for('optisensus.business-api.host')

async function checkActor(actor: string, signal: AbortSignal): Promise<AccessLoss | null> {
  const response = await readSession(signal)
  const body = await readJsonRecord(response)
  const id = asRecord(body?.user)?.id
  if (!response.ok || body?.status !== 'ok' || typeof id !== 'string' || !id) return 'unavailable'
  return sha256HexOf(new TextEncoder().encode(id)) === actor ? null : 'changed'
}

// 正式守卫异步观察响应。渲染前需等待本次读取之后的权限快照。
async function checkScope(detail: WorkbenchDetail, signal: AbortSignal) {
  const response = await readWorkbenchDetail(detail.workspace.id, detail.workbench, signal)
  return response.ok ? snapshotLoss(await readJsonRecord(response), detail) : 'unavailable'
}

function validContext({ actor, detail, projectId }: HostOptions) {
  return (
    /^[a-f0-9]{64}$/u.test(actor) &&
    !snapshotLoss({ ...detail, status: 'ok' }, detail) &&
    Boolean(projectId) &&
    detail.projects.some((project) => project.id === projectId)
  )
}

function retireAll(pending: Pending) {
  for (const retire of pending.values()) retire()
  pending.clear()
}

function installHostGuard(actor: string, detail: WorkbenchDetail, stop: (reason: AccessLoss) => void) {
  const original = window.fetch
  const native = original.bind(window)
  const uninstall = installAccessGuard(native, actor, detail, stop)
  return () => {
    uninstall()
    if (window.fetch === native) window.fetch = original
  }
}

function createHostRun(options: RunOptions): HostRun {
  const { actor, detail, signal, pending, isActive, release, stop, session } = options

  return async function run<T>(
    read: (signal: AbortSignal) => Promise<T>,
    render: (value: T) => void,
    target: unknown = render,
  ) {
    if (!isActive() || signal.aborted) return
    pending.get(target)?.()
    let current = true
    // 结束旧调用的等待，不取消已发出的业务请求，也不替调用者重试。
    const retired = new Promise<void>((resolve) => {
      pending.set(target, () => {
        current = false
        resolve()
      })
    })

    function canContinue(loss: AccessLoss | null) {
      // 已过期的核验不可用不影响新请求，明确的失权仍对整个绑定生效。
      if (loss && (current || loss !== 'unavailable')) stop(loss)
      return current && !loss
    }

    async function execute() {
      if (!canContinue(await checkActor(actor, signal))) return
      // 取帧等专用代理不经过工作台写入守卫，调用前也要核对项目权限。
      if (!canContinue(await checkScope(detail, signal))) return
      const value = await read(signal)
      if (!current) return
      if (!canContinue(await checkScope(detail, signal))) return
      const activeSession = session()
      if (activeSession) await activeSession.check()
      else if (!canContinue(await checkActor(actor, signal))) return
      if (current) render(value)
    }

    try {
      await Promise.race([execute(), retired])
    } catch (error) {
      if (current) {
        release()
        throw error
      }
    } finally {
      if (current) pending.delete(target)
    }
  }
}

// actor、detail 和 projectId 由同源服务端按正式项目页的访问上下文提供。
// 同一显示目标应复用 render，或显式传入相同的稳定 target。
export function bindBusinessHost(options: HostOptions) {
  const { actor, detail, projectId, clear, onLoss } = options
  const page = window as HostPage
  const controller = new AbortController()
  const { signal } = controller
  const pending: Pending = new Map()
  let guard: (() => void) | undefined
  let session: ReturnType<typeof openNarrationSession> | undefined

  function release() {
    if (page[owner] !== release) return
    delete page[owner]
    retireAll(pending)
    window.removeEventListener('pagehide', release)
    session?.release()
    guard?.()
    try {
      clear()
    } finally {
      controller.abort()
    }
  }

  function stop(reason: AccessLoss) {
    if (page[owner] !== release) return
    release()
    if (!page[owner]) onLoss(reason)
  }

  const run = createHostRun({
    actor,
    detail,
    signal,
    pending,
    isActive: () => page[owner] === release,
    release,
    stop,
    session: () => session,
  })

  page[owner]?.()
  if (page[owner]) throw new Error('页面已重新绑定')
  page[owner] = release
  try {
    if (!validContext(options)) throw new Error('请提供已核验的项目上下文')
    guard = installHostGuard(actor, detail, stop)
    if (detail.workbench === 'jm') {
      session = openNarrationSession(detail.workspace.id, projectId, actor, stop)
    }
    window.addEventListener('pagehide', release)
    return { run, release, signal }
  } catch (error) {
    release()
    throw error
  }
}
