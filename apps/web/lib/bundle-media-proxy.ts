import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
import { cancelBody, requestSignalWithTimeout } from './proxy-body.ts'

const mediaRoute =
  /^\/api\/workbench\/workspaces\/[\w-]+\/workbenches\/(?:ic|cy|jm)\/bundles\/(?:bnd|bcp)_[a-f0-9-]{36}\/media\/[\w-][\w.-]{0,127}$/u
const allowed = /^(?:image\/(?:jpeg|png|webp|svg\+xml)|video\/mp4|audio\/(?:wav|mpeg)|model\/gltf-binary)$/u

export function isBundleMediaPath(path: string) {
  return mediaRoute.test(path)
}

function unavailable(status = 502) {
  return jsonError(status, 'BUNDLE_MEDIA_UNAVAILABLE', '暂时无法读取该媒体')
}

function validRange(range: string, length: number) {
  const parts = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(range)
  return parts && Number(parts[2]) - Number(parts[1]) + 1 === length && Number(parts[2]) < Number(parts[3])
}

function mediaHeaders(res: Response) {
  const type = res.headers.get('content-type')?.split(';', 1)[0] ?? ''
  const length = Number(res.headers.get('content-length'))
  if (!allowed.test(type) || !Number.isSafeInteger(length) || length < 1 || length > 512 * 1024 * 1024) return
  const headers = new Headers({
    'Content-Type': type,
    'Content-Length': String(length),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; style-src-attr 'unsafe-inline'; sandbox",
  })
  if (res.status === 206) {
    const range = res.headers.get('content-range') ?? ''
    if (!validRange(range, length)) return
    headers.set('Content-Range', range)
  }
  return headers
}

async function proxyResponse(res: Response) {
  if (res.status === 200 || res.status === 206) {
    const headers = mediaHeaders(res)
    if (headers && res.body) return new Response(res.body, { status: res.status, headers })
  }
  await cancelBody(res)
  if (res.status === 416) {
    const value = res.headers.get('content-range') ?? ''
    if (/^bytes \*\/\d+$/u.test(value))
      return jsonError(416, 'UNSATISFIABLE_RANGE', '请求范围无效', { 'Content-Range': value })
  }
  return unavailable([400, 401, 403, 404, 416].includes(res.status) ? res.status : 502)
}

export async function proxyBundleMedia(request: Request) {
  const url = new URL(request.url)
  if (url.search || !isBundleMediaPath(url.pathname)) return unavailable(400)
  if (!sameOriginRequest(request)) return unavailable(403)
  const base = resolveBusinessApiBase()
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return unavailable(401)
  if (!base) return unavailable(503)
  const headers = new Headers({ Cookie: cookie, 'Accept-Encoding': 'identity' })
  const range = request.headers.get('range')
  if (range !== null) {
    if (!/^bytes=\d{0,12}-\d{0,12}$/u.test(range) || range === 'bytes=-') return unavailable(416)
    headers.set('Range', range)
  }
  try {
    const res = await fetch(base + '/v1' + url.pathname.slice('/api'.length), {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: requestSignalWithTimeout(request, 120000),
    })
    return await proxyResponse(res)
  } catch {
    return unavailable(503)
  }
}
