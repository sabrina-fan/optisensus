export const SESSION_COOKIE_NAME = 'better-auth.session_token'
const SECURE_SESSION_COOKIE_NAME = `__Secure-${SESSION_COOKIE_NAME}`

export type SessionCookieStore = {
  get(name: string): { value: string } | undefined
}

export function readSessionCookie(store: SessionCookieStore): string | undefined {
  for (const name of [SECURE_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME]) {
    const value = store.get(name)?.value
    if (value) return `${name}=${value}`
  }
  return undefined
}

function parseBaseUrl(raw: string): URL | undefined {
  try {
    return new URL(raw)
  } catch {
    return undefined
  }
}

function isValidBaseUrl(url: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username || url.password) return false
  return !url.search && !url.hash
}

export function resolveBusinessApiBase(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
  const raw = env.OPTISENSUS_API_BASE_URL?.trim() || 'http://127.0.0.1:3001'
  const url = parseBaseUrl(raw)
  if (!url || !isValidBaseUrl(url)) return undefined
  return url.toString().replace(/\/+$/u, '')
}
