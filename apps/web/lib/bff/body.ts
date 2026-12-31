import { declaredLengthExceeds, readBoundedStream, openBoundedRequestBody } from '../proxy-body.ts'
import { jsonError, unavailable, type BusinessDomain } from './boundary.ts'

type BodyResult<T = ArrayBuffer> = { ok: true; body: T | undefined } | { ok: false; response: Response }

function failure(
  domain: BusinessDomain,
  tooLarge: boolean,
  draft = false,
): { ok: false; response: Response } {
  if (!tooLarge)
    return { ok: false, response: jsonError(400, domain + '_BODY_UNREADABLE', '请求内容无法读取') }
  return {
    ok: false,
    response: draft
      ? jsonError(413, 'JM_DRAFT_TOO_LARGE', '草稿内容过大')
      : jsonError(413, domain + '_PAYLOAD_TOO_LARGE', '请求内容过大'),
  }
}

export async function uploadRequest(
  request: Request,
  limit: number,
  domain: BusinessDomain,
  onTooLarge: () => void = () => undefined,
): Promise<BodyResult<ArrayBuffer | ReadableStream<Uint8Array>>> {
  const opened = await openBoundedRequestBody(request, limit, 256 * 1024, onTooLarge)
  if (request.signal.aborted) {
    if (opened.ok && opened.body instanceof ReadableStream) await opened.body.cancel().catch(() => undefined)
    return { ok: false, response: unavailable(domain, true) }
  }
  return opened.ok ? { ok: true, body: opened.body } : failure(domain, opened.tooLarge)
}

export async function bufferedRequest(
  request: Request,
  limit: number,
  domain: BusinessDomain,
  draft = false,
): Promise<BodyResult> {
  if (request.method === 'GET') return { ok: true, body: undefined }
  if (declaredLengthExceeds(request, limit)) {
    await request.body?.cancel().catch(() => undefined)
    return failure(domain, true, draft)
  }
  const result = await readBoundedStream(request.body, limit, request.signal)
  if (request.signal.aborted) return { ok: false, response: unavailable(domain, true) }
  if (!result.ok) return failure(domain, result.tooLarge, draft)
  return { ok: true, body: requestBuffer(result.bytes, domain) }
}

function requestBuffer(bytes: Uint8Array, domain: BusinessDomain): ArrayBuffer | undefined {
  const { buffer, byteLength } = bytes
  if (byteLength === 0 && domain !== 'CANVAS_ARCHIVE') return undefined
  if (buffer instanceof ArrayBuffer && buffer.byteLength === byteLength) return buffer
  return bytes.slice().buffer
}
