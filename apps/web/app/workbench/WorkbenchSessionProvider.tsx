'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { asRecord } from '../../lib/identity-client.ts'

export type WorkbenchSessionUser = {
  id: string
  name: string
  email: string
}

type WorkbenchSessionValue = { user: WorkbenchSessionUser | null }
type WorkbenchSessionState = { key: string; user: WorkbenchSessionUser | null }
type BrowserFetch = typeof window.fetch
type KeyRef = { current: string }
type CommitSession = (key: string, next: WorkbenchSessionUser | null, revision: number) => void
type SessionControl = { active: boolean; checking: boolean; revision: number }
type SessionBridge = {
  guard: { current: BrowserFetch | undefined }
  observed: boolean
  cleanup: () => void
}

const WorkbenchSessionContext = createContext<WorkbenchSessionValue | undefined>(undefined)
const SESSION_PATH = '/api/workbench'
const pristineFetch: BrowserFetch | undefined = typeof window === 'undefined' ? undefined : window.fetch

export function useWorkbenchSession(): WorkbenchSessionValue | undefined {
  return useContext(WorkbenchSessionContext)
}

function isSessionRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  try {
    const raw = input instanceof Request ? input.url : String(input)
    const url = new URL(raw, window.location.origin)
    if (url.origin !== window.location.origin || url.pathname !== SESSION_PATH) return false
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    return method === 'GET'
  } catch {
    return false
  }
}

function parseSessionUser(payload: unknown): WorkbenchSessionUser | null {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return null
  const account = asRecord(body.user)
  if (
    typeof account?.id !== 'string' ||
    account.id.length === 0 ||
    typeof account.name !== 'string' ||
    typeof account.email !== 'string'
  ) {
    return null
  }
  return { id: account.id, name: account.name, email: account.email }
}

async function responseUser(response: Response): Promise<WorkbenchSessionUser | null> {
  if (!response.ok) return null
  try {
    return parseSessionUser(await response.json())
  } catch {
    return null
  }
}

function sessionRequestInit(): RequestInit {
  return {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  }
}

function observeSessionResponse(response: Response, key: string, revision: number, commit: CommitSession) {
  void responseUser(response).then((next) => commit(key, next, revision))
}

function restoreBrowserFetch() {
  if (pristineFetch && window.fetch !== pristineFetch) window.fetch = pristineFetch
}

function installSessionBridge(
  state: SessionControl,
  initialKeyRef: KeyRef,
  commit: CommitSession,
): SessionBridge {
  const guard: { current: BrowserFetch | undefined } = { current: undefined }
  if (!pristineFetch || window.fetch !== pristineFetch) {
    guard.current = window.fetch
    return { guard, observed: false, cleanup: () => undefined }
  }
  let pending: Promise<Response> | undefined
  const baseFetch = window.fetch
  const wrapped: BrowserFetch = (input, init) => {
    if (!isSessionRequest(input, init)) return baseFetch(input, init)
    if (pending) return pending.then((response) => response.clone())
    const key = initialKeyRef.current
    const revision = ++state.revision
    const source = baseFetch(input, init).then((response) => {
      observeSessionResponse(response.clone(), key, revision, commit)
      return response
    })
    pending = source
    const clear = () => {
      if (pending === source) pending = undefined
    }
    void source.then(clear, clear)
    return source.then((response) => response.clone())
  }
  window.fetch = wrapped
  return { guard, observed: true, cleanup: () => queueMicrotask(restoreBrowserFetch) }
}

async function runSessionCheck(
  state: SessionControl,
  bridge: SessionBridge,
  initialKeyRef: KeyRef,
  commit: CommitSession,
) {
  if (!state.active || state.checking) return
  if (bridge.guard.current && window.fetch === bridge.guard.current) return
  bridge.guard.current = undefined
  state.checking = true
  const key = initialKeyRef.current
  let revision = 0
  try {
    if (!bridge.observed) revision = ++state.revision
    const response = await window.fetch(SESSION_PATH, sessionRequestInit())
    if (bridge.observed) return
    const next = await responseUser(response)
    commit(key, next, revision)
  } catch {
    if (!bridge.observed) commit(key, null, revision)
  } finally {
    state.checking = false
  }
}

function listenForSessionRevalidation(check: () => void) {
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) check()
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') check()
  }
  window.addEventListener('focus', check)
  window.addEventListener('pageshow', onPageShow)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    window.removeEventListener('focus', check)
    window.removeEventListener('pageshow', onPageShow)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

export function WorkbenchSessionProvider({
  initialUser,
  children,
}: {
  initialUser: WorkbenchSessionUser | null
  children: ReactNode
}) {
  const initialKey = initialUser ? `${initialUser.id}\u0000${initialUser.name}\u0000${initialUser.email}` : ''
  const initialKeyRef = useRef(initialKey)
  initialKeyRef.current = initialKey
  const [session, setSession] = useState<WorkbenchSessionState>({ key: initialKey, user: initialUser })
  const user = session.key === initialKey ? session.user : initialUser
  const value = useMemo(() => ({ user }), [user])

  useEffect(() => {
    const state: SessionControl = { active: true, checking: false, revision: 0 }
    const commit: CommitSession = (key, next, revision) => {
      if (!state.active || key !== initialKeyRef.current || revision !== state.revision) return
      setSession({ key, user: next })
    }
    const bridge = installSessionBridge(state, initialKeyRef, commit)
    const check = () => void runSessionCheck(state, bridge, initialKeyRef, commit)
    const stopListening = listenForSessionRevalidation(check)
    return () => {
      state.active = false
      stopListening()
      bridge.cleanup()
    }
  }, [])

  return <WorkbenchSessionContext.Provider value={value}>{children}</WorkbenchSessionContext.Provider>
}
