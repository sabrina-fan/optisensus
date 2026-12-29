import { cache } from 'react'
import { asRecord, type JsonRecord } from '../../lib/identity-client.ts'

type WorkbenchData = {
  user: { id: string; name: string; email: string; platformAdmin: boolean }
  entry: { id: string; protected: boolean }
  ordinaryUser: boolean
}

type LoadResult =
  | { kind: 'data'; data: WorkbenchData }
  | { kind: 'redirect'; to: string }
  | { kind: 'unavailable'; message: string }

function parseUser(user: JsonRecord | undefined): WorkbenchData['user'] | undefined {
  if (typeof user?.id !== 'string') return undefined
  if (typeof user.name !== 'string' || typeof user.email !== 'string') return undefined
  return { id: user.id, name: user.name, email: user.email, platformAdmin: user.role === 'platform_admin' }
}

function parseEntry(value: unknown): WorkbenchData['entry'] | undefined {
  const entry = asRecord(value)
  if (typeof entry?.id !== 'string' || entry.protected !== true) return undefined
  return { id: entry.id, protected: true }
}

function parseWorkbench(payload: unknown): WorkbenchData | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok') return undefined
  const account = asRecord(body.user)
  const user = parseUser(account)
  const entry = parseEntry(body.entry)
  return user && entry ? { user, entry, ordinaryUser: account?.role === 'user' } : undefined
}

async function requestWorkbench(baseUrl: string, cookie: string): Promise<LoadResult> {
  let status = 0
  let payload: unknown
  try {
    const response = await fetch(`${baseUrl}/v1/workbench`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    status = response.status
    payload = await response.json().catch(() => undefined)
  } catch {
    return { kind: 'unavailable', message: '业务服务暂不可用，请稍后重试' }
  }
  if (status === 401) return { kind: 'redirect', to: '/login' }
  if (status === 403 && asRecord(payload)?.code === 'PASSWORD_CHANGE_REQUIRED') {
    return { kind: 'redirect', to: '/change-password' }
  }
  const data = status === 200 ? parseWorkbench(payload) : undefined
  return data ? { kind: 'data', data } : { kind: 'unavailable', message: '工作台暂时无法进入，请稍后重试' }
}

// 同一次服务端渲染中，布局与页面共享同一次会话读取。
export const loadWorkbench = cache(requestWorkbench)
