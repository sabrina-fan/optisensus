import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Readable } from 'node:stream'
import { RawBodyAdmission, type RawBodyLease } from './raw-body-admission.ts'
import { resolveApiUploadLimits, type ApiUploadLimits } from './upload-limits.ts'

const JSON_ARCHIVE_OVERHEAD = 64 * 1024
const rawBodyReleases = new WeakMap<FastifyRequest, () => void>()

type ParserError = Error & { statusCode: number; code: string }

function parserError(
  code: string,
  statusCode: number,
  message: string,
  Ctor: ErrorConstructor = Error,
): ParserError {
  const error = new Ctor(message) as ParserError
  error.statusCode = statusCode
  error.code = code
  return error
}

function bodyTooLarge(): ParserError {
  return parserError('FST_ERR_CTP_BODY_TOO_LARGE', 413, 'Request body is too large', RangeError)
}

function rawBodyBusy(): ParserError {
  return parserError('RAW_UPLOAD_BUSY', 503, '上传请求繁忙，请稍后重试')
}

function invalidContentLength(): ParserError {
  return parserError(
    'FST_ERR_CTP_INVALID_CONTENT_LENGTH',
    400,
    'Request body size did not match Content-Length',
    RangeError,
  )
}

function emptyJsonBody(): ParserError {
  return parserError(
    'FST_ERR_CTP_EMPTY_JSON_BODY',
    400,
    "Body cannot be empty when content-type is set to 'application/json'",
  )
}

function invalidJsonBody(): ParserError {
  return parserError(
    'FST_ERR_CTP_INVALID_JSON_BODY',
    400,
    "Body is not valid JSON but content-type is set to 'application/json'",
  )
}

function pathnameOf(url: string): string {
  const index = url.indexOf('?')
  return index === -1 ? url : url.slice(0, index)
}

function isArchiveJsonPath(pathname: string): boolean {
  return /\/imports\/(?:preflight|confirm)$/u.test(pathname) || pathname.endsWith('/canvases/archive/import')
}

function jsonLimitFor(request: FastifyRequest, limits: ApiUploadLimits): number {
  const pathname = pathnameOf(request.url)
  return isArchiveJsonPath(pathname) ? limits.archiveBase64Chars + JSON_ARCHIVE_OVERHEAD : limits.json
}

function declaredLengthOf(request: FastifyRequest): number | undefined {
  const raw = request.headers['content-length']
  if (typeof raw !== 'string' || !/^\d+$/u.test(raw.trim())) return undefined
  const parsed = Number(raw.trim())
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

function parseJson(text: string): unknown {
  let poisoned = false
  const parsed: unknown = JSON.parse(text, (key, value: unknown) => {
    if (key === '__proto__' || key === 'constructor') poisoned = true
    return value
  })
  if (poisoned) throw new Error('unsafe json key')
  return parsed
}

function readJsonBody(
  request: FastifyRequest,
  payload: Readable,
  limits: ApiUploadLimits,
  done: (error: ParserError | null, body?: unknown) => void,
): void {
  const bodyLimit = jsonLimitFor(request, limits)
  const declared = declaredLengthOf(request)
  if (declared !== undefined && declared > bodyLimit) {
    done(bodyTooLarge())
    return
  }
  readBodyChunks({ payload, bodyLimit, declared }, (error, bytes) => {
    if (error) return done(error)
    if (!bytes?.length) return done(emptyJsonBody())
    let value: unknown
    try {
      value = parseJson(bytes.toString('utf8'))
    } catch {
      return done(invalidJsonBody())
    }
    done(null, value)
  })
}

function registerJsonParser(fastify: FastifyInstance, limits: ApiUploadLimits): void {
  fastify.removeContentTypeParser('application/json')
  fastify.addContentTypeParser('application/json', (request, payload, done) => {
    readJsonBody(request, payload as unknown as Readable, limits, done)
  })
}

function addBufferParser(
  fastify: FastifyInstance,
  admission: RawBodyAdmission,
  contentType: string | string[],
  bodyLimit: number,
): void {
  fastify.addContentTypeParser(contentType, (request, payload, done) => {
    readRawBody(request, payload as unknown as Readable, bodyLimit, admission, done)
  })
}

function releaseRawBody(request: FastifyRequest): void {
  const release = rawBodyReleases.get(request)
  if (release === undefined) return
  rawBodyReleases.delete(request)
  release()
}

function trackRawBody(request: FastifyRequest, lease: RawBodyLease): void {
  const release = (): void => {
    rawBodyReleases.delete(request)
    lease.release()
  }
  rawBodyReleases.set(request, release)
  request.raw.once('aborted', release)
  request.raw.once('error', release)
}

function registerRawBodyLifecycle(fastify: FastifyInstance): void {
  fastify.addHook('onResponse', async (request) => {
    releaseRawBody(request)
  })
  fastify.addHook('onError', async (request) => {
    releaseRawBody(request)
  })
  fastify.addHook('onRequestAbort', async (request) => {
    releaseRawBody(request)
  })
}

type BodyRead = {
  readonly payload: Readable
  readonly bodyLimit: number
  readonly declared: number | undefined
  readonly lease?: RawBodyLease
}

function rawCompletion(
  context: BodyRead,
  chunks: Buffer[],
  total: number,
): {
  error: ParserError | null
  body?: Buffer
} {
  if (context.declared !== undefined && total !== context.declared) {
    return { error: invalidContentLength() }
  }
  return { error: null, body: Buffer.concat(chunks, total) }
}

function readBodyChunks(context: BodyRead, finish: (error: ParserError | null, body?: Buffer) => void): void {
  const { payload } = context
  const chunks: Buffer[] = []
  let total = 0
  let settled = false
  const complete = (error: ParserError | null, body?: Buffer): void => {
    if (settled) return
    settled = true
    payload.removeListener('data', onData)
    payload.removeListener('end', onEnd)
    chunks.length = 0
    finish(error, body)
  }
  const onData = (chunk: Buffer | string): void => {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    const next = total + buffer.byteLength
    if (next > context.bodyLimit) {
      payload.pause()
      complete(bodyTooLarge())
      return
    }
    if (context.declared !== undefined && next > context.declared) {
      payload.pause()
      complete(invalidContentLength())
      return
    }
    if (context.declared === undefined && context.lease?.reserve(buffer.byteLength) === false) {
      payload.pause()
      complete(rawBodyBusy())
      return
    }
    total = next
    chunks.push(buffer)
  }
  const onEnd = (): void => {
    const completion = rawCompletion(context, chunks, total)
    complete(completion.error, completion.body)
  }
  const onFailure = (): void => {
    complete(parserError('FST_ERR_CTP_BODY_UNREADABLE', 400, 'Request aborted'))
  }
  payload.on('data', onData)
  payload.on('end', onEnd)
  payload.on('error', onFailure)
  payload.once('aborted', onFailure)
  payload.on('close', () => {
    if (!payload.readableEnded) onFailure()
  })
  payload.resume()
}

function readRawBody(
  request: FastifyRequest,
  payload: Readable,
  bodyLimit: number,
  admission: RawBodyAdmission,
  onDone: (error: ParserError | null, body?: unknown) => void,
): void {
  const declared = declaredLengthOf(request)
  if (declared !== undefined && declared > bodyLimit) {
    onDone(bodyTooLarge())
    return
  }
  const lease = admission.acquire()
  if (lease === undefined) {
    onDone(rawBodyBusy())
    return
  }
  if (declared !== undefined && !lease.reserve(declared)) {
    lease.release()
    onDone(rawBodyBusy())
    return
  }
  trackRawBody(request, lease)
  readBodyChunks({ payload, bodyLimit, declared, lease }, (error, body) => {
    if (error !== null) releaseRawBody(request)
    onDone(error, body)
  })
}

export function registerApiBodyParsers(
  fastify: FastifyInstance,
  limits: ApiUploadLimits = resolveApiUploadLimits(),
): void {
  const admission = new RawBodyAdmission(limits.rawBodyConcurrency, limits.rawBodyInFlightBytes)
  registerRawBodyLifecycle(fastify)
  registerJsonParser(fastify, limits)
  addBufferParser(fastify, admission, ['application/pdf'], limits.pdfBytes)
  addBufferParser(
    fastify,
    admission,
    [
      'audio/wav',
      'audio/x-wav',
      'audio/mpeg',
      'audio/mp4',
      'audio/aac',
      'audio/ogg',
      'audio/flac',
      'audio/webm',
      'audio/opus',
    ],
    limits.audioBytes,
  )
  for (const contentType of [
    'application/octet-stream',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'image/png',
    'image/jpeg',
    'image/webp',
  ]) {
    addBufferParser(fastify, admission, contentType, limits.binaryBytes)
  }
}

export const API_JSON_ARCHIVE_OVERHEAD = JSON_ARCHIVE_OVERHEAD
