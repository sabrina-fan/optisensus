type ReadGrant = { method: string; purpose: string; expiresAt: string; url: string; versionId: string }

function hasReadableSyntax(raw: string) {
  return !/[\s\\]/u.test(raw) && !raw.startsWith('//')
}

function absoluteHttpUrl(raw: string) {
  if (!/^https?:\/\/[^/]/iu.test(raw) || !URL.canParse(raw)) return undefined
  return new URL(raw)
}

function allowedTransport(url: URL) {
  if (url.username || url.password) return false
  return (
    url.protocol === 'https:' ||
    url.origin === globalThis.location?.origin ||
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  )
}

function readableUrl(raw: string) {
  if (!hasReadableSyntax(raw)) return false
  if (raw.startsWith('/')) return true
  const url = absoluteHttpUrl(raw)
  return url ? allowedTransport(url) : false
}

export function currentReadGrant<T extends ReadGrant>(
  grant: T | undefined,
  purpose: 'preview' | 'transfer',
): T | undefined {
  return grant?.method === 'GET' &&
    grant.purpose === purpose &&
    Date.parse(grant.expiresAt) > Date.now() &&
    grant.versionId.trim() &&
    readableUrl(grant.url)
    ? grant
    : undefined
}
