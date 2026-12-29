'use client'

import { AppShell, StateView, type ShellWorkspaceGroup, type StateAction } from '@optisensus/ui'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { asRecord, readJsonRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { sha256HexOf } from '../../../lib/upload-stream.ts'
import type { WorkbenchDetail, WorkbenchRole } from '../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../WorkbenchShell.tsx'

type AccessLoss = 'expired' | 'denied' | 'changed' | 'permissions' | 'unavailable'
type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
type StopAccess = (reason: AccessLoss) => void

type SnapshotBase = {
  workbench: WorkbenchDetail['workbench']
  workspaceId: string
  entitlementId: string
  role: WorkbenchRole
  canWrite: boolean
  canConfigure: boolean
  canManageMembers: boolean
}

type AccessSnapshot = SnapshotBase & { projects: Map<string, boolean> }
type AccessChecker = {
  check: () => Promise<AccessLoss | null>
  observe: (response: Response, path: string, method: string) => void
}
type GuardState = { stopped: boolean }
type FetchContext = { fetch: Fetch; detail: WorkbenchDetail; checker: AccessChecker; state: GuardState }

type LossCopy = {
  kind: 'session-expired' | 'forbidden' | 'error'
  eyebrow: string
  title: string
  description: string
  action: string
  href?: string
}

const CHECK_TIMEOUT_MS = 5000
const overviewAction: StateAction = {
  label: '返回工作空间总览',
  href: '/workbench',
  testId: 'workbench-access-overview',
}
const lossCopy: Record<AccessLoss, LossCopy> = {
  expired: {
    kind: 'session-expired',
    eyebrow: 'WORKBENCH · 会话失效',
    title: '登录已失效',
    description: '请重新登录后再查看工作台。',
    action: '重新登录',
    href: '/login',
  },
  denied: {
    kind: 'forbidden',
    eyebrow: 'WORKBENCH · 访问受限',
    title: '无权访问该工作台',
    description: '工作台权限已撤销，或当前账号无权访问。',
    action: '重新检查权限',
  },
  changed: {
    kind: 'forbidden',
    eyebrow: 'WORKBENCH · 会话切换',
    title: '登录账号已切换',
    description: '当前页面属于之前的账号，请按当前账号重新加载。',
    action: '按当前账号重新加载',
  },
  permissions: {
    kind: 'forbidden',
    eyebrow: 'WORKBENCH · 权限变化',
    title: '工作台权限已变更',
    description: '当前账号的角色或项目权限已发生变化，请重新加载后继续。',
    action: '重新加载工作台',
  },
  unavailable: {
    kind: 'error',
    eyebrow: 'WORKBENCH · 工作台详情',
    title: '工作台暂不可用',
    description: '暂时无法核对工作台权限，旧内容已隐藏。请稍后重试。',
    action: '重试',
  },
}

function isRole(value: unknown): value is WorkbenchRole {
  return value === 'admin' || value === 'member' || value === 'viewer'
}

function isWorkbench(value: unknown): value is WorkbenchDetail['workbench'] {
  return value === 'ic' || value === 'cy' || value === 'jm'
}

function parseScopeBase(body: JsonRecord): SnapshotBase | undefined {
  const workspace = asRecord(body.workspace)
  if (!workspace) return undefined
  const { workbench, entitlementId, role, canWrite, canConfigure, canManageMembers } = body
  if (typeof workspace.id !== 'string') return undefined
  if (!isWorkbench(workbench)) return undefined
  if (typeof entitlementId !== 'string') return undefined
  if (!isRole(role)) return undefined
  if (typeof canWrite !== 'boolean') return undefined
  if (typeof canConfigure !== 'boolean') return undefined
  if (typeof canManageMembers !== 'boolean') return undefined
  return {
    workbench,
    workspaceId: workspace.id,
    entitlementId,
    role,
    canWrite,
    canConfigure,
    canManageMembers,
  }
}

function parseProject(value: unknown, projects: Map<string, boolean>) {
  const project = asRecord(value)
  if (!project) return false
  if (typeof project.id !== 'string') return false
  if (typeof project.canWrite !== 'boolean') return false
  if (projects.has(project.id)) return false
  projects.set(project.id, project.canWrite)
  return true
}

function parseProjects(value: unknown) {
  if (!Array.isArray(value)) return undefined
  const projects = new Map<string, boolean>()
  for (const row of value) if (!parseProject(row, projects)) return undefined
  return projects
}

function parseSnapshot(payload: unknown): AccessSnapshot | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const base = parseScopeBase(body)
  if (!base) return undefined
  const projects = parseProjects(body.projects)
  if (!projects) return undefined
  return { ...base, projects }
}

function matchesSnapshot(current: AccessSnapshot, detail: WorkbenchDetail) {
  if (
    current.workbench !== detail.workbench ||
    current.workspaceId !== detail.workspace.id ||
    current.entitlementId !== detail.entitlementId ||
    current.role !== detail.role ||
    current.canWrite !== detail.canWrite ||
    current.canConfigure !== detail.canConfigure ||
    current.canManageMembers !== detail.canManageMembers ||
    current.projects.size !== detail.projects.length
  )
    return false
  return detail.projects.every((project) => current.projects.get(project.id) === project.canWrite)
}

function workbenchPath(detail: WorkbenchDetail) {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(detail.workspace.id) +
    '/workbenches/' +
    encodeURIComponent(detail.workbench) +
    '/projects'
  )
}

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

function checkInit(): RequestInit {
  return {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  }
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
    const response = await nativeFetch('/api/workbench', checkInit())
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
    const response = await nativeFetch(workbenchPath(detail), checkInit())
    const loss = statusLoss(response.status, true)
    if (loss) return loss
    if (!response.ok) return 'unavailable'
    const snapshot = parseSnapshot(await readJsonRecord(response))
    if (!snapshot) return 'unavailable'
    return matchesSnapshot(snapshot, detail) ? null : 'permissions'
  } catch {
    return 'unavailable'
  }
}

async function verifyAccess(nativeFetch: Fetch, actor: string, detail: WorkbenchDetail) {
  const sessionLoss = await verifySession(nativeFetch, actor)
  if (sessionLoss) return sessionLoss
  return verifyScope(nativeFetch, detail)
}

async function inspectSessionResponse(response: Response, actor: string, stop: StopAccess) {
  const fingerprint = await readUserFingerprint(response.clone())
  if (!fingerprint) stop('unavailable')
  else if (fingerprint !== actor) stop('changed')
}

async function inspectDetailResponse(response: Response, detail: WorkbenchDetail, stop: StopAccess) {
  const snapshot = parseSnapshot(await readJsonRecord(response.clone()))
  if (!snapshot) stop('unavailable')
  else if (!matchesSnapshot(snapshot, detail)) stop('permissions')
}

function createAccessChecker(
  nativeFetch: Fetch,
  actor: string,
  detail: WorkbenchDetail,
  stop: StopAccess,
): AccessChecker {
  const detailRequest = workbenchPath(detail)
  let pending: Promise<AccessLoss | null> | undefined
  const finish = (reason: AccessLoss | null) => {
    if (reason) stop(reason)
    return reason
  }
  const check = () => {
    if (pending) return pending
    const current = verifyAccess(nativeFetch, actor, detail)
      .then(finish)
      .finally(() => {
        if (pending === current) pending = undefined
      })
    pending = current
    return current
  }
  const observe = (response: Response, path: string, method: string) => {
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
  return { check, observe }
}

function guardFetch(input: RequestInfo | URL, init: RequestInit | undefined, context: FetchContext) {
  const { fetch: nativeFetch, detail, checker, state } = context
  const path = pathOf(input)
  if (!path || !relevantPath(path, detail)) return nativeFetch(input, init)
  if (state.stopped) return Promise.reject(cancelled())
  const method = methodOf(input, init)
  if (method === 'GET' || method === 'HEAD') {
    return nativeFetch(input, init).then((response) => {
      checker.observe(response, path, method)
      return response
    })
  }
  return checker.check().then((reason) => {
    if (reason || state.stopped) throw cancelled()
    return nativeFetch(input, init).then((response) => {
      checker.observe(response, path, method)
      return response
    })
  })
}

function installAccessGuard(nativeFetch: Fetch, actor: string, detail: WorkbenchDetail, onLoss: StopAccess) {
  const state: GuardState = { stopped: false }
  let active = true
  const stop = (reason: AccessLoss) => {
    if (!active || state.stopped) return
    state.stopped = true
    onLoss(reason)
  }
  const checker = createAccessChecker(nativeFetch, actor, detail, stop)
  const context: FetchContext = { fetch: nativeFetch, detail, checker, state }
  const guarded: Fetch = (input, init) => guardFetch(input, init, context)
  window.fetch = guarded
  const recheck = () => {
    if (!state.stopped) void checker.check()
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') recheck()
  }
  window.addEventListener('focus', recheck)
  window.addEventListener('pageshow', recheck)
  document.addEventListener('visibilitychange', onVisibility)
  recheck()
  return () => {
    active = false
    window.removeEventListener('focus', recheck)
    window.removeEventListener('pageshow', recheck)
    document.removeEventListener('visibilitychange', onVisibility)
    if (window.fetch === guarded) window.fetch = nativeFetch
  }
}

function reloadPage() {
  window.location.reload()
}

function StateForLoss({ reason }: { reason: AccessLoss }) {
  const actions = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    actions.current?.querySelector<HTMLElement>('button, a')?.focus()
  }, [])
  const copy = lossCopy[reason]
  const stateActions = useMemo<readonly StateAction[]>(() => {
    const primary: StateAction = copy.href
      ? {
          label: copy.action,
          href: copy.href,
          tone: 'primary' as const,
          testId: 'workbench-access-primary',
        }
      : {
          label: copy.action,
          onClick: reloadPage,
          tone: 'primary' as const,
          testId: 'workbench-access-primary',
        }
    return [primary, overviewAction]
  }, [copy])
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workbench-access-shell">
      <div className="state-page" ref={actions}>
        <StateView
          kind={copy.kind}
          testId={'workbench-access-' + reason}
          eyebrow={copy.eyebrow}
          title={copy.title}
          description={copy.description}
          actions={stateActions}
        />
      </div>
    </AppShell>
  )
}

export function WorkbenchAccessGuard({
  actor,
  detail,
  navigation,
  activeKey,
  children,
}: {
  actor: string
  detail: WorkbenchDetail
  navigation: readonly ShellWorkspaceGroup[]
  activeKey: string
  children: ReactNode
}) {
  const [loss, setLoss] = useState<AccessLoss | null>(null)
  useLayoutEffect(() => {
    const nativeFetch = window.fetch.bind(window)
    return installAccessGuard(nativeFetch, actor, detail, setLoss)
  }, [actor, detail])
  if (loss) return <StateForLoss reason={loss} />
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      {children}
    </WorkbenchShell>
  )
}
