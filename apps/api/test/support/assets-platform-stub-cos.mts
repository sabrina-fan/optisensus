import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeContentType, readBody, sendError, sendJson, sha256 } from './assets-platform-stub-http.mts'
import type {
  StubGrant,
  StubState,
  StubUpload,
  StubVersion,
  StubWrite,
} from './assets-platform-stub-types.mts'

type CosIo = {
  request: IncomingMessage
  response: ServerResponse
  url: URL
  pathname: string
  method: string
}

async function handleUploadGrant(
  state: StubState,
  io: CosIo,
  grant: Extract<StubGrant, { kind: 'upload' }>,
): Promise<void> {
  const { request, response, url, method } = io
  if (grant.revoked) {
    sendError(response, 403, 'GRANT_INVALID', '授权无效')
    return
  }
  const upload = state.uploads.get(grant.uploadId)
  if (upload === undefined || upload.status !== 'pending') {
    sendError(response, 409, 'UPLOAD_NOT_PENDING', '上传会话已结束')
    return
  }
  const partRaw = url.searchParams.get('partNumber')
  if (method !== 'PUT' || partRaw === null) {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const partNumber = parsePartNumber(partRaw, upload)
  if (partNumber === null) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return
  }
  await storePart(state, request, response, upload, partNumber)
}

function parsePartNumber(raw: string, upload: StubUpload): number | null {
  const partNumber = /^\d+$/u.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > upload.partCount) return null
  return partNumber
}

async function storePart(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  upload: StubUpload,
  partNumber: number,
): Promise<void> {
  const body = await readBody(request, state.config.partSizeBytes ?? 8 * 2)
  if (body === null) {
    sendError(response, 413, 'OBJECT_TOO_LARGE', '对象大小超出授权限制')
    return
  }
  const contentType = request.headers['content-type']
  if (
    normalizeContentType(typeof contentType === 'string' ? contentType : '') !==
    normalizeContentType(upload.contentType)
  ) {
    sendError(response, 415, 'CONTENT_TYPE_NOT_ALLOWED', '对象类型与授权不符')
    return
  }
  const expectedSize =
    partNumber < upload.partCount
      ? upload.partSizeBytes
      : upload.byteSize - upload.partSizeBytes * (upload.partCount - 1)
  if (body.length !== expectedSize) {
    sendError(response, 400, 'PART_SIZE_MISMATCH', '分片大小不符合约定')
    return
  }
  upload.parts.set(partNumber, body)
  sendJson(response, 200, { partNumber, byteSize: body.length, sha256: sha256(body) })
}

function sendRead(response: ServerResponse, version: StubVersion, range: string | undefined): void {
  const baseHeaders: Record<string, string> = {
    'content-type': version.contentType,
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
  }
  if (range === undefined) {
    response.writeHead(200, { ...baseHeaders, 'content-length': String(version.bytes.length) })
    response.end(version.bytes)
    return
  }
  const bounds = parseRange(range, version.bytes.length)
  if (bounds === null) {
    sendRangeNotSatisfiable(response, baseHeaders, version.bytes.length)
    return
  }
  const [start, endRaw] = bounds
  const slice = version.bytes.subarray(start, endRaw + 1)
  response.writeHead(206, {
    ...baseHeaders,
    'content-range': `bytes ${start}-${endRaw}/${version.bytes.length}`,
    'content-length': String(slice.length),
  })
  response.end(slice)
}

function parseRange(range: string, length: number): [number, number] | null {
  const match = /^bytes=(\d+)-(\d*)$/u.exec(range)
  if (match === null) return null
  const start = Number(match[1])
  const endRaw = match[2] === '' ? length - 1 : Number(match[2])
  if (start > endRaw || endRaw >= length) return null
  return [start, endRaw]
}

function sendRangeNotSatisfiable(
  response: ServerResponse,
  headers: Record<string, string>,
  length: number,
): void {
  response.writeHead(416, { ...headers, 'content-range': `bytes */${length}` })
  response.end()
}

function contentTypeAllowed(request: IncomingMessage, write: StubWrite): boolean {
  const header = request.headers['content-type']
  const actual = normalizeContentType(typeof header === 'string' ? header : '')
  return actual === normalizeContentType(write.contentType)
}

function grantWriteOf(state: StubState, grant: Extract<StubGrant, { kind: 'write' }>): StubWrite | undefined {
  const write = state.writes.get(grant.writeId)
  return write?.scope.ownerNamespace === grant.scope.ownerNamespace ? write : undefined
}

async function handleWriteGrant(
  state: StubState,
  io: CosIo,
  grant: Extract<StubGrant, { kind: 'write' }>,
): Promise<void> {
  const { request, response, method } = io
  if (method !== 'PUT') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const write = grantWriteOf(state, grant)
  if (write === undefined) {
    sendError(response, 403, 'GRANT_INVALID', '授权无效')
    return
  }
  if (write.status !== 'pending') {
    sendError(response, 409, 'WRITE_NOT_PENDING', '写入会话已结束')
    return
  }
  if (!contentTypeAllowed(request, write)) {
    sendError(response, 415, 'CONTENT_TYPE_NOT_ALLOWED', '对象类型与授权不符')
    return
  }
  const body = await readBody(request, write.maxBytes)
  if (body === null) {
    sendError(response, 413, 'OBJECT_TOO_LARGE', '对象内容不符合授权限制')
    return
  }
  if (body.length === 0) {
    sendError(response, 400, 'INVALID_INPUT', '对象内容不符合授权限制')
    return
  }
  write.bytes = body
  sendJson(response, 200, { writeId: write.writeId, byteSize: body.length, sha256: sha256(body) })
}

function handleReadGrant(state: StubState, io: CosIo, grant: Extract<StubGrant, { kind: 'read' }>): void {
  const { request, response, method } = io
  if (method !== 'GET') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const version = state.versions.get(grant.versionId)
  if (version === undefined || version.status !== 'ready') {
    sendError(response, 403, 'GRANT_DENIED', '授权不可用')
    return
  }
  const range = request.headers.range
  sendRead(response, version, range)
}

export async function handleCosGrant(state: StubState, io: CosIo): Promise<void> {
  const { url, pathname, response } = io
  const grantId = decodeURIComponent(pathname.slice('/v1/cos/grants/'.length))
  const signature = url.searchParams.get('sig')
  const grant = state.grants.get(grantId)
  if (signature !== grantId || grant === undefined) {
    sendError(response, 403, 'GRANT_INVALID', '授权无效')
    return
  }
  if (grant.expiresAt * 1000 <= Date.now()) {
    sendError(response, 403, 'GRANT_EXPIRED', '授权已过期')
    return
  }
  if (grant.kind === 'upload') {
    await handleUploadGrant(state, io, grant)
    return
  }
  if (grant.kind === 'write') {
    await handleWriteGrant(state, io, grant)
    return
  }
  handleReadGrant(state, io, grant)
}
