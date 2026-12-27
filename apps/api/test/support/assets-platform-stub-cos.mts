import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeContentType, readBody, sendError, sendJson, sha256 } from './assets-platform-stub-http.mts'
import { consumeFault, sameGrantScope } from './assets-platform-stub-state.mts'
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

function sendCorruptRead(
  response: ServerResponse,
  headers: Record<string, string>,
  version: StubVersion,
  corruption: StubState['readCorruption'],
): boolean {
  if (corruption === null) return false
  if (corruption === 'empty') {
    response.writeHead(200, { ...headers, 'content-length': '0' })
    response.end()
    return true
  }
  if (corruption === 'content-type') {
    response.writeHead(200, {
      ...headers,
      'content-type': 'text/plain; charset=utf-8',
      'content-length': String(version.bytes.length),
    })
    response.end(version.bytes)
    return true
  }
  if (corruption === 'content-length') {
    response.writeHead(200, {
      ...headers,
      'content-length': String(version.bytes.length + 16),
    })
    response.end(version.bytes)
    return true
  }
  const cut = Math.max(1, Math.floor(version.bytes.length / 2))
  response.writeHead(200, { ...headers, 'content-length': String(version.bytes.length) })
  response.write(version.bytes.subarray(0, cut))
  setImmediate(() => response.destroy())
  return true
}

async function sendGatedRead(
  response: ServerResponse,
  headers: Record<string, string>,
  version: StubVersion,
  gate: NonNullable<StubState['nextReadGate']>,
): Promise<void> {
  const size = Math.max(
    1,
    Math.min(version.bytes.length, gate.chunkSize ?? Math.max(1, Math.floor(version.bytes.length / 2))),
  )
  const first = version.bytes.subarray(0, size)
  const rest = version.bytes.subarray(size)
  await new Promise<void>((resolveWait) => {
    let settled = false
    const onClose = (): void => {
      if (settled || response.writableFinished) return
      settled = true
      response.off('close', onClose)
      gate.abort()
      resolveWait()
    }
    response.on('close', onClose)
    response.writeHead(200, { ...headers, 'content-length': String(version.bytes.length) })
    gate.start()
    if (first.length > 0) response.write(first)
    gate.first()
    void gate.waitRelease.then(() => {
      if (settled) return
      settled = true
      response.off('close', onClose)
      response.once('finish', () => gate.finish())
      response.end(rest)
      if (response.writableFinished) gate.finish()
      resolveWait()
    })
  })
}

async function sendPlainRead(
  state: StubState,
  response: ServerResponse,
  headers: Record<string, string>,
  version: StubVersion,
): Promise<void> {
  const gate = state.nextReadGate
  state.nextReadGate = null
  if (gate === null) {
    response.writeHead(200, { ...headers, 'content-length': String(version.bytes.length) })
    response.end(version.bytes)
    return
  }
  await sendGatedRead(response, headers, version, gate)
}

function sendRangeRead(
  response: ServerResponse,
  headers: Record<string, string>,
  version: StubVersion,
  range: string,
): void {
  const bounds = parseRange(range, version.bytes.length)
  if (bounds === null) {
    sendRangeNotSatisfiable(response, headers, version.bytes.length)
    return
  }
  const [start, endRaw] = bounds
  const slice = version.bytes.subarray(start, endRaw + 1)
  response.writeHead(206, {
    ...headers,
    'content-range': `bytes ${start}-${endRaw}/${version.bytes.length}`,
    'content-length': String(slice.length),
  })
  response.end(slice)
}

async function sendRead(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  version: StubVersion,
  range: string | undefined,
): Promise<void> {
  const headers: Record<string, string> = {
    'content-type': version.contentType,
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
  }
  const corruption = state.readCorruption
  state.readCorruption = null
  if (sendCorruptRead(response, headers, version, corruption)) return
  if (range === undefined) {
    await sendPlainRead(state, response, headers, version)
    return
  }
  sendRangeRead(response, headers, version, range)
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
  return write && sameGrantScope(write.scope, grant.scope) ? write : undefined
}

function writeOpen(response: ServerResponse, write: StubWrite, grant: StubGrant) {
  if (!grantValid(response, grant)) return false
  if (write.status !== 'pending') {
    sendError(response, 409, 'WRITE_NOT_PENDING', '写入会话已结束')
    return false
  }
  return true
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
  if (!writeOpen(response, write, grant)) return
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
  if (!writeOpen(response, write, grant)) return
  write.bytes = body
  sendJson(response, 200, { writeId: write.writeId, byteSize: body.length, sha256: sha256(body) })
}

async function handleReadGrant(
  state: StubState,
  io: CosIo,
  grant: Extract<StubGrant, { kind: 'read' }>,
): Promise<void> {
  const { request, response, method } = io
  if (method !== 'GET') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  if (consumeFault(state, 'read', response)) return
  const version = state.versions.get(grant.versionId)
  if (version === undefined || version.status !== 'ready') {
    sendError(response, 403, 'GRANT_DENIED', '授权不可用')
    return
  }
  const range = request.headers.range
  await sendRead(state, request, response, version, range)
}

function grantValid(response: ServerResponse, grant: StubGrant) {
  if (grant.revoked) {
    sendError(response, 403, 'GRANT_INVALID', '授权无效')
    return false
  }
  if (Math.round(grant.expiresAt * 1000) <= Date.now()) {
    sendError(response, 403, 'GRANT_EXPIRED', '授权已过期')
    return false
  }
  return true
}

export async function handleCosGrant(state: StubState, io: CosIo): Promise<void> {
  const { url, pathname, response } = io
  const grantId = decodeURIComponent(pathname.slice('/v1/cos/grants/'.length))
  const signature = url.searchParams.get('sig')
  const grant = state.grants.get(grantId)
  if (signature !== grantId || !grant) {
    sendError(response, 403, 'GRANT_INVALID', '授权无效')
    return
  }
  if (!grantValid(response, grant)) return
  if (grant.kind === 'upload') {
    await handleUploadGrant(state, io, grant)
    return
  }
  if (grant.kind === 'write') {
    await handleWriteGrant(state, io, grant)
    return
  }
  await handleReadGrant(state, io, grant)
}
