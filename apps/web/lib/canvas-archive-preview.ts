import { readSessionCookie } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
import { cancelBody, requestSignalWithTimeout } from './proxy-body.ts'

const maxSize = 512 * 1024 * 1024
const mediaType =
  /^(?:model\/vnd\.optisensus\.bundle|image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|webm)|audio\/(?:mpeg|wav|mp4|aac|ogg|flac|webm))$/u

function unavailable(status: number) {
  return jsonError(status, 'CANVAS_PREVIEW_UNAVAILABLE', '无法预览该媒体')
}

function session(headers: Headers) {
  const pairs =
    headers
      .get('cookie')
      ?.split(';')
      .map((part) => part.trim()) ?? []
  return readSessionCookie({
    get(name) {
      const pair = pairs.find((item) => item.startsWith(name + '='))
      return pair ? { value: pair.slice(name.length + 1) } : undefined
    },
  })
}

function previewQuery(url: URL) {
  const params = url.searchParams
  const version = params.get('version') ?? ''
  const nodeId = params.get('nodeId') ?? ''
  if (params.size !== 2 || url.search.split('&').length !== 2) return
  if (!/^[1-9]\d{0,15}$/u.test(version) || !Number.isSafeInteger(Number(version))) return
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(nodeId)) return
  return new URLSearchParams({ version, nodeId })
}

type ByteRange = { start: number; end: number } | { suffix: number }

function parseRange(value: string): ByteRange | undefined {
  const parts = /^bytes=(\d{0,15})-(\d{0,15})$/iu.exec(value)
  if (!parts) return
  if (!parts[1]) return Number(parts[2]) > 0 ? { suffix: Number(parts[2]) } : undefined
  const start = Number(parts[1])
  const end = parts[2] ? Number(parts[2]) : Infinity
  return start <= end ? { start, end } : undefined
}

function matchesRange(value: string, range: ByteRange, length: number) {
  const parts = /^bytes (\d{1,9})-(\d{1,9})\/([1-9]\d{0,8})$/u.exec(value)
  if (!parts) return false
  const total = Number(parts[3])
  const start = 'suffix' in range ? Math.max(total - range.suffix, 0) : range.start
  const end = 'suffix' in range ? total - 1 : Math.min(total - 1, range.end)
  return total <= maxSize && length === end - start + 1 && value === `bytes ${start}-${end}/${total}`
}

const safeHeaders = {
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}

function unsatisfiable(value: string, range: ByteRange) {
  const parts = /^bytes \*\/(0|[1-9]\d{0,8})$/u.exec(value)
  const total = Number(parts?.[1])
  if (!parts || total > maxSize) return unavailable(502)
  const withinBounds =
    'suffix' in range
      ? range.suffix <= total
      : range.start < total && (!Number.isFinite(range.end) || range.end < total)
  if (withinBounds) return unavailable(502)
  return new Response(null, {
    status: 416,
    headers: { ...safeHeaders, 'Content-Range': value, 'Content-Length': '0' },
  })
}

function mediaHeaders(response: Response) {
  const type = response.headers.get('content-type')?.toLowerCase() ?? ''
  const length = response.headers.get('content-length') ?? ''
  if (!mediaType.test(type) || !/^[1-9]\d{0,8}$/u.test(length) || Number(length) > maxSize) return
  if (response.headers.get('accept-ranges') !== 'bytes' || response.headers.has('content-encoding')) return
  return new Headers({ ...safeHeaders, 'Content-Type': type, 'Content-Length': length })
}

function previewHeaders(response: Response, range: ByteRange | undefined) {
  const headers = mediaHeaders(response)
  if (!headers) return
  const value = response.headers.get('content-range')
  if (!range) return response.status === 200 && value === null ? headers : undefined
  if (response.status !== 206 || !value || !matchesRange(value, range, Number(headers.get('content-length'))))
    return
  headers.set('Content-Range', value)
  return headers
}

function checkedStream(body: ReadableStream<Uint8Array>, remaining: number) {
  const reader = body.getReader()
  const cancel = () => reader.cancel().catch(() => undefined)
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await reader.read().catch(() => undefined)
      if (chunk?.done && remaining === 0) {
        controller.close()
      } else if (chunk && !chunk.done && chunk.value.byteLength <= remaining) {
        remaining -= chunk.value.byteLength
        controller.enqueue(chunk.value)
      } else {
        controller.error(new Error('CANVAS_PREVIEW_STREAM_INVALID'))
        await cancel()
      }
    },
    cancel,
  })
}

async function previewResponse(response: Response, range: ByteRange | undefined) {
  const headers = previewHeaders(response, range)
  if (headers && response.body) {
    const stream = checkedStream(response.body, Number(headers.get('content-length')))
    return new Response(stream, { status: response.status, headers })
  }
  await cancelBody(response)
  if (response.status === 416 && range)
    return unsatisfiable(response.headers.get('content-range') ?? '', range)
  return unavailable(
    [400, 401, 403, 404, 409, 410, 412, 422].includes(response.status) ? response.status : 502,
  )
}

export async function proxyCanvasPreview(request: Request, endpoint: string) {
  if (!sameOriginRequest(request)) return unavailable(403)
  const query = previewQuery(new URL(request.url))
  if (!query) return unavailable(400)
  const cookie = session(request.headers)
  if (!cookie) return unavailable(401)
  const headers = new Headers({ Cookie: cookie, 'Accept-Encoding': 'identity' })
  const raw = request.headers.get('range')
  const range = raw === null ? undefined : parseRange(raw)
  if (raw !== null && !range) return unavailable(416)
  if (raw) headers.set('Range', raw)
  try {
    const response = await fetch(endpoint + '?' + query.toString(), {
      headers,
      redirect: 'error',
      cache: 'no-store',
      signal: requestSignalWithTimeout(request, 120_000),
    })
    return await previewResponse(response, range)
  } catch {
    return unavailable(503)
  }
}
