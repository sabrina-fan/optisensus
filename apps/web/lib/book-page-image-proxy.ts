import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
import { cancelBody, readBoundedStream, requestSignalWithTimeout } from './proxy-body.ts'

const pagePath =
  /^\/api\/workbench\/workspaces\/ws_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/workbenches\/cy\/books\/[a-f0-9]{16}\/pages\/([1-9]\d{0,3})\/image$/u
const maxBytes = 16 * 1024 * 1024

export function isBookPageImagePath(path: string) {
  // 非规范编码也不能落回会重新编码路径的 JSON 代理。
  try {
    return /\/workbenches\/[^/]+\/books\/[^/]*\/pages\/.*\/image(?:\/|$)/u.test(decodeURIComponent(path))
  } catch {
    return false
  }
}

function unavailable(status = 502) {
  return jsonError(status, 'BOOK_PAGE_IMAGE_UNAVAILABLE', '无法读取书页图片')
}

function matchesFrame(view: DataView, offset: number, headers: Headers) {
  const height = view.getUint16(offset + 5)
  const width = view.getUint16(offset + 7)
  if (!width || !height || width > 1500 || height > 8192 || width * height > 10_000_000) return false
  return headers.get('x-image-width') === String(width) && headers.get('x-image-height') === String(height)
}

// 仅接受业务端画布输出的基线 JPEG，核对帧尺寸和扫描段，避免把错误正文当图片返回。
function matchesJpeg(bytes: Uint8Array, headers: Headers) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8 || view.getUint16(bytes.length - 2) !== 0xffd9)
    return false
  return matchesSegments(view, headers)
}

function validSegment(marker: number, size: number, remaining: number) {
  return marker >= 0xff01 && size >= 2 && size + 2 < remaining - 2
}

function matchesSegments(view: DataView, headers: Headers) {
  let frame = false
  for (let i = 2; i + 4 < view.byteLength; i += 2 + view.getUint16(i + 2)) {
    const marker = view.getUint16(i)
    const size = view.getUint16(i + 2)
    if (!validSegment(marker, size, view.byteLength - i)) return false
    if (marker === 0xffda) return frame && size >= 8
    if (marker !== 0xffc0) continue
    if (frame || size < 11 || size !== 8 + 3 * view.getUint8(i + 9)) return false
    if (!matchesFrame(view, i, headers)) return false
    frame = true
  }
  return false
}

function imageLength(headers: Headers, page: string) {
  if (
    headers.get('content-type')?.toLowerCase() !== 'image/jpeg' ||
    headers.has('content-encoding') ||
    headers.has('content-range')
  )
    return
  if (
    headers.get('x-page-number') !== page ||
    headers.get('x-book-page') !== page ||
    headers.get('x-page-variant') !== 'page'
  )
    return
  return boundedLength(headers)
}

function boundedLength(headers: Headers) {
  const length = headers.get('content-length') ?? ''
  return /^[1-9]\d{0,7}$/u.test(length) && Number(length) <= maxBytes ? Number(length) : undefined
}

async function imageResponse(res: Response, page: string) {
  const length = res.status === 200 ? imageLength(res.headers, page) : undefined
  if (!length) {
    await cancelBody(res)
    return unavailable([400, 401, 403, 404, 409, 410, 422].includes(res.status) ? res.status : 502)
  }
  const body = await readBoundedStream(res.body, length)
  if (!body.ok || body.bytes.length !== length || !matchesJpeg(body.bytes, res.headers)) return unavailable()
  return new Response(body.bytes.slice(), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(length),
      'X-Page-Number': page,
      'X-Book-Page': page,
      'X-Page-Variant': 'page',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}

function requestedPage(url: URL) {
  const page = pagePath.exec(url.pathname)?.[1]
  return page && Number(page) <= 1500 && !url.search ? page : undefined
}

export async function proxyBookPageImage(request: Request) {
  const url = new URL(request.url)
  const page = requestedPage(url)
  if (request.method !== 'GET') return unavailable(405)
  if (!page) return unavailable(400)
  if (!sameOriginRequest(request)) return unavailable(403)
  const cookie = readSessionCookie(await cookies())
  if (!cookie || /[;\s]/u.test(cookie)) return unavailable(401)
  const base = resolveBusinessApiBase()
  if (!base) return unavailable(503)
  try {
    const res = await fetch(base + '/v1' + url.pathname.slice('/api'.length), {
      headers: { Cookie: cookie, Accept: 'image/jpeg', 'Accept-Encoding': 'identity' },
      cache: 'no-store',
      redirect: 'error',
      signal: requestSignalWithTimeout(request, 30000),
    })
    return await imageResponse(res, page)
  } catch {
    return unavailable(503)
  }
}
