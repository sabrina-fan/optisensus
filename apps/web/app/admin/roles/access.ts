import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { asRecord, readJsonRecord } from '../../../lib/identity-client.ts'

export const spacesPath = '/v1/admin/role-spaces'
export function identifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_:-][\w.:-]{0,127}$/u.test(value)
}
export function rolePath(id: string) {
  if (!identifier(id)) throw Error('工作空间编号无效')
  return '/v1/workspaces/' + encodeURIComponent(id) + '/roles'
}
export async function request(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  const base = resolveBusinessApiBase()
  if (!base) return undefined
  try {
    const response = await fetch(base + path, {
      method,
      redirect: 'error',
      cache: 'no-store',
      headers: {
        Cookie: cookie,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    })
    const data = await readJsonRecord(response)
    return { ok: response.ok && !!data, status: response.status, data }
  } catch {
    return undefined
  }
}

export async function read(path: string) {
  const reply = await request(path)
  if (reply?.status === 401) redirect('/login')
  if (reply?.status === 403) redirect('/workbench')
  return reply?.ok ? reply.data : undefined
}

export function rows(value: unknown) {
  if (!Array.isArray(value)) throw Error('授权列表无效')
  return value.map((v: unknown) => {
    const row = asRecord(v)
    if (!row) throw Error('授权信息无效')
    return row
  })
}
export function id(value: unknown) {
  if (!identifier(value)) throw Error('授权编号无效')
  return value
}

export const benches = ['ic', 'cy', 'jm'] as const
export type Bench = (typeof benches)[number]
export function bench(value: unknown): Bench {
  if (value === 'ic' || value === 'cy' || value === 'jm') return value
  throw Error('工作台无效')
}
export const labels = { admin: '工作台管理员', member: '普通用户', viewer: '只读用户' }
export function role(value: unknown) {
  if (value === 'admin' || value === 'member' || value === 'viewer') return value
  throw Error('角色无效')
}
