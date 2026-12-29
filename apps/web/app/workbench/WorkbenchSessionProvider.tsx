'use client'

import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  useSessionRevalidation,
  type ScopeCheck,
  type Access,
  type SessionSource,
} from './use-session-revalidation.ts'
import {
  sessionIdentity,
  type SessionIdentity,
  type WorkbenchSessionUser,
} from '../../lib/workbench-session-identity.ts'

export type { WorkbenchSessionUser } from '../../lib/workbench-session-identity.ts'

type WorkbenchSessionValue = {
  user: SessionIdentity | null
  access: Access
  scope: RefObject<ScopeCheck | null>
}
type BrowserFetch = typeof window.fetch
const WorkbenchSessionContext = createContext<WorkbenchSessionValue | undefined>(undefined)
const SESSION_PATH = '/api/workbench'
const pristineFetch: BrowserFetch | undefined = typeof window === 'undefined' ? undefined : window.fetch

export function useWorkbenchSession(): WorkbenchSessionValue | undefined {
  return useContext(WorkbenchSessionContext)
}

// 每个独立入口只有一项授权策略，在 Provider 订阅浏览器事件前登记。
export function useSessionAccess(check: ScopeCheck) {
  const session = useWorkbenchSession()
  const scope = session?.scope
  useLayoutEffect(() => {
    if (!scope) return
    scope.current = check
    return () => {
      scope.current = null
    }
  }, [check, scope])
  return session?.access ?? 'changed'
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

// 兼容工作台仍由其他调用方直接读取的会话。已有访问守卫接管时由它负责复核。
const legacySource: SessionSource = (observe) => {
  const base = window.fetch
  if (base !== pristineFetch) {
    return {
      read: (input, init) => window.fetch(input, init),
      suspended: () => window.fetch === base,
      cleanup: () => undefined,
    }
  }
  let pending: Promise<Response> | undefined
  function shared(input: RequestInfo | URL, init?: RequestInit) {
    if (!pending) {
      pending = base(input, init).finally(() => {
        pending = undefined
      })
    }
    return pending.then((response) => response.clone())
  }
  const wrapped: BrowserFetch = (input, init) => {
    if (!isSessionRequest(input, init)) return base(input, init)
    const request = shared(input, init)
    observe(request.then((response) => response.clone()))
    return request
  }
  window.fetch = wrapped
  return {
    read: shared,
    suspended: () => false,
    cleanup: () => {
      if (window.fetch === wrapped) window.fetch = base
    },
  }
}

export function WorkbenchSessionProvider({
  initialUser,
  children,
}: {
  initialUser: SessionIdentity | WorkbenchSessionUser | null
  children: ReactNode
}) {
  const scope = useRef<ScopeCheck | null>(null)
  const identity = initialUser && 'id' in initialUser ? sessionIdentity(initialUser) : initialUser
  const { user, access } = useSessionRevalidation(identity, scope, legacySource)
  const value = useMemo(() => ({ user, access, scope }), [user, access])
  return <WorkbenchSessionContext.Provider value={value}>{children}</WorkbenchSessionContext.Provider>
}
