'use client'

import { useEffect, useState, type RefObject } from 'react'
import { asRecord, readJsonRecord } from '../../lib/identity-client.ts'
import { sessionIdentity, type SessionIdentity } from '../../lib/workbench-session-identity.ts'

export type Access = 'active' | 'offline' | 'changed'
export type ScopeCheck = (account: Record<string, unknown>, signal: AbortSignal) => Access | Promise<Access>
type Session = { user: SessionIdentity | null; access: Access }
type Observe = (request: Promise<Response>) => void
export type SessionSource = (observe: Observe) => {
  read: typeof fetch
  cleanup: () => void
  suspended: () => boolean
}
const changed: Session = { user: null, access: 'changed' }
const offline: Session = { user: null, access: 'offline' }

function sessionUser(account: Record<string, unknown>) {
  const { id, name, email } = account
  if (typeof id !== 'string' || !id || typeof name !== 'string' || typeof email !== 'string') return null
  return sessionIdentity({ id, name, email })
}

async function verify(
  request: Promise<Response>,
  scope: ScopeCheck | null,
  current: () => boolean,
  signal: AbortSignal,
): Promise<Session> {
  const response = await request
  if (response.status >= 500) return offline
  if (!response.ok) return changed
  const body = await readJsonRecord(response)
  if (body?.status !== 'ok') return changed
  const account = asRecord(body.user)
  if (!account) return changed
  const user = sessionUser(account)
  if (!user || !current()) return changed
  const access = scope ? await scope(account, signal) : 'active'
  return { access, user: access === 'active' ? user : null }
}

// 同一轮唤醒合并；读取中再次唤醒则废弃旧结果，并在结束时补读一次。
function listen(wake: () => Promise<void>, invalidate: () => void, signal: AbortSignal) {
  let scheduled = false
  let running = false
  let repeat = false
  async function drain() {
    running = true
    do {
      repeat = false
      await wake()
    } while (repeat && !signal.aborted)
    running = false
  }
  function check() {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
    })
    invalidate()
    if (running) repeat = true
    else void drain()
  }
  window.addEventListener('focus', check, { signal })
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) check()
    },
    { signal },
  )
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'visible') check()
    },
    { signal },
  )
}

export function useSessionRevalidation(
  initialUser: SessionIdentity | null,
  scope: RefObject<ScopeCheck | null>,
  legacy: SessionSource,
) {
  const key = JSON.stringify([initialUser?.accountKey, initialUser?.name, initialUser?.email])
  const [state, setState] = useState<Session & { key: string }>({ key, user: initialUser, access: 'active' })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let revision = 0
    async function accept(request: Promise<Response>) {
      const current = ++revision
      const check = scope.current
      const next = await verify(
        request,
        check,
        () => !signal.aborted && revision === current && scope.current === check,
        AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      ).catch(() => offline)
      if (signal.aborted || current !== revision) return
      if (check !== scope.current) {
        await wake()
        return
      }
      setState({ ...next, key })
    }
    const source = scope.current ? undefined : legacy((request) => void accept(request))
    async function wake() {
      const read = source?.read ?? window.fetch
      await accept(
        read('/api/workbench', {
          cache: 'no-store',
          credentials: 'same-origin',
          redirect: 'error',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        }),
      )
    }
    listen(
      async () => {
        if (!source?.suspended()) await wake()
      },
      () => {
        revision++
        if (!source?.suspended()) setState((last) => ({ ...last, user: null }))
      },
      signal,
    )
    return () => {
      controller.abort()
      source?.cleanup()
    }
  }, [key, scope, legacy])
  return state.key === key ? state : { key, user: initialUser, access: 'active' as const }
}
