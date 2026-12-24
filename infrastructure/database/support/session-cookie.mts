import assert from 'node:assert/strict'

export type SessionCookie = { header: string; signed: string; token: string; raw: string }

export function parseSessionCookie(
  setCookie: readonly string[],
  name = 'better-auth.session_token',
): SessionCookie {
  const raw = setCookie.find((item) => item.startsWith(`${name}=`))
  assert.ok(raw, `应设置 ${name} Cookie: ${setCookie.join(' | ')}`)
  const first = raw.split(';', 1)[0]!
  const signed = decodeURIComponent(first.slice(name.length + 1))
  const dot = signed.lastIndexOf('.')
  assert.ok(dot > 0, 'Better Auth 会话 Cookie 应包含签名')
  assert.match(raw, /HttpOnly/u)
  assert.match(raw, /SameSite=Lax/u)
  assert.match(raw, /Path=\//u)
  return { header: first, signed, token: signed.slice(0, dot), raw }
}

export function signInCookie(result: { setCookie: string[] }): SessionCookie {
  const cookie = parseSessionCookie(result.setCookie)
  assert.match(cookie.raw, /Max-Age=3600/u)
  assert.ok(cookie.token.length >= 32, 'Better Auth 会话令牌应足够长')
  assert.notEqual(cookie.signed, cookie.token, 'Cookie 值应为 Better Auth 签名令牌')
  return cookie
}

export function tamperedCookie(cookie: SessionCookie): string {
  const dot = cookie.signed.lastIndexOf('.')
  const signature = cookie.signed.slice(dot + 1)
  const replacement = signature[0] === 'A' ? 'B' : 'A'
  const tampered = `${cookie.signed.slice(0, dot)}.${replacement}${signature.slice(1)}`
  return `better-auth.session_token=${encodeURIComponent(tampered)}`
}
