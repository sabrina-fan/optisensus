import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { sha256HexOf } from '../../../../../../lib/upload-stream.ts'

// 服务端页面与浏览器使用同一只读接口，避免历史导航复用已退出账号的页面参数。
export async function loginFingerprint(base = '', headers: HeadersInit = {}) {
  const response = await fetch(base + '/api/auth/get-session', {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers,
  })
  const payload = response.ok ? await readJsonRecord(response) : undefined
  return fingerprint(payload)
}

export function currentExpiry(value: unknown) {
  return typeof value === 'string' && Date.parse(value) > Date.now()
}

function validId(value: unknown) {
  return typeof value === 'string' && value.length > 0
}

function fingerprint(payload: Record<string, unknown> | undefined) {
  const session = asRecord(payload?.session)
  const user = asRecord(payload?.user)
  if (!session || !user || user.mustChangePassword || session.userId !== user.id) return ''
  if (!validId(session.id) || !validId(user.id)) return ''
  if (!currentExpiry(session.expiresAt)) return ''
  return sha256HexOf(new TextEncoder().encode(JSON.stringify([user.id, session.id])))
}
