export const SAFE_RESPONSE_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers?: Readonly<Record<string, string>>,
): Response {
  return new Response(JSON.stringify({ code, message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SAFE_RESPONSE_HEADERS,
      ...headers,
    },
  })
}

function configuredWebOrigin(): string | undefined {
  const raw = process.env.OPTISENSUS_PUBLIC_WEB_URL?.trim()
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

function forwardedProtocol(request: Request, fallback: string): string {
  const raw = request.headers.get('x-forwarded-proto')?.split(',', 1)[0]?.trim().toLowerCase()
  return raw === 'http' || raw === 'https' ? `${raw}:` : fallback
}

function originFromHost(protocol: string, host: string | undefined): string | undefined {
  if (!host || /[\s@/\\?#]/u.test(host)) return undefined
  try {
    const candidate = new URL(`${protocol}//${host}`)
    return candidate.host ? candidate.origin : undefined
  } catch {
    return undefined
  }
}

function expectedRequestOrigin(request: Request): string | undefined {
  const configured = configuredWebOrigin()
  if (configured) return configured
  const url = new URL(request.url)
  const protocol = forwardedProtocol(request, url.protocol)
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',', 1)[0]?.trim()
  const host = forwardedHost || request.headers.get('host')?.trim()
  return host === undefined ? url.origin : originFromHost(protocol, host)
}

export function sameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
  const rawOrigin = request.headers.get('origin')?.trim()
  if (!rawOrigin) return true
  let origin: string
  try {
    origin = new URL(rawOrigin).origin
  } catch {
    return false
  }
  const expected = expectedRequestOrigin(request)
  return expected !== undefined && origin === expected
}

export type BusinessDomain = 'AUTH' | 'WORKBENCH' | 'FRAME_JOB' | 'LIBRARY' | 'CANVAS_ARCHIVE'

export function unavailable(domain: BusinessDomain, aborted = false) {
  if (aborted && domain === 'FRAME_JOB') return jsonError(499, 'FRAME_JOB_ABORTED', '请求已取消')
  return jsonError(503, domain + '_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
}

export function guardRequest(request: Request, domain: BusinessDomain) {
  if (request.method !== 'GET' && !sameOriginRequest(request))
    return jsonError(403, domain + '_ORIGIN_FORBIDDEN', '请求来源不受信任')
  if (request.signal.aborted) return unavailable(domain, true)
  return undefined
}
