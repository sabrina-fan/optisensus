import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { iso, readJson, sendError, sendJson, sha256 } from './assets-platform-stub-http.mts'
import {
  consumeFault,
  createVersion,
  grantUrl,
  sameScope,
  verifyToken,
  versionView,
} from './assets-platform-stub-state.mts'
import type { StubState, StubWrite } from './assets-platform-stub-types.mts'

const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const CONTENT_TYPE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/u

type WriteInput = {
  contentType: string
  maxBytes: number
  retentionClass: StubWrite['retentionClass']
}

function retentionClassOf(value: unknown): StubWrite['retentionClass'] | undefined {
  if (value === undefined) return 'temp'
  if (value === 'temp' || value === 'original' || value === 'result') return value
  return undefined
}

function writeInputOf(body: Record<string, unknown> | null): WriteInput | null {
  if (
    body === null ||
    Object.keys(body).some((key) => !['contentType', 'maxBytes', 'retentionClass'].includes(key))
  ) {
    return null
  }
  const retentionClass = retentionClassOf(body.retentionClass)
  if (retentionClass === undefined) return null
  if (
    typeof body.contentType !== 'string' ||
    body.contentType.length > 127 ||
    !CONTENT_TYPE_PATTERN.test(body.contentType.trim())
  ) {
    return null
  }
  if (typeof body.maxBytes !== 'number' || !Number.isSafeInteger(body.maxBytes) || body.maxBytes < 1) {
    return null
  }
  return {
    contentType: body.contentType.trim().toLowerCase(),
    maxBytes: body.maxBytes,
    retentionClass,
  }
}

function writeGrantView(write: StubWrite, request: IncomingMessage): Record<string, unknown> {
  return {
    grantId: write.grantId,
    url: grantUrl(
      {
        grantId: write.grantId,
        kind: 'write',
        scope: write.scope,
        writeId: write.writeId,
        expiresAt: Math.floor(write.expiresAt / 1000),
      },
      request,
    ),
    method: 'PUT',
    expiresAt: iso(write.expiresAt),
    writeId: write.writeId,
    maxBytes: write.maxBytes,
    contentType: write.contentType,
  }
}

export async function handleWriteGrantsCollection(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
): Promise<void> {
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const caller = verifyToken(state, request, response, 'storage.write')
  if (caller === null) return
  const input = writeInputOf(await readJson(request))
  if (input === null) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return
  }
  const writeId = `wr_${randomUUID()}`
  const grantId = `gstub_${randomUUID()}`
  const expiresAt = Date.now() + (state.config.writeGrantTtlSeconds ?? 30) * 1000
  const write: StubWrite = {
    writeId,
    grantId,
    scope: caller.scope,
    status: 'pending',
    contentType: input.contentType,
    maxBytes: input.maxBytes,
    retentionClass: input.retentionClass,
    expiresAt,
  }
  state.writes.set(writeId, write)
  state.grants.set(grantId, {
    grantId,
    kind: 'write',
    scope: caller.scope,
    writeId,
    expiresAt: Math.floor(expiresAt / 1000),
  })
  sendJson(response, 201, { writeId, grant: writeGrantView(write, request) })
}

function validFileName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 255 && value.trim().length > 0
}

function completeInputOf(body: Record<string, unknown> | null): { sha256: string; fileName?: string } | null {
  if (body === null || Object.keys(body).some((key) => !['sha256', 'fileName'].includes(key))) {
    return null
  }
  if (typeof body.sha256 !== 'string' || !SHA256_PATTERN.test(body.sha256)) return null
  if (body.fileName !== undefined && !validFileName(body.fileName)) return null
  return {
    sha256: body.sha256,
    ...(typeof body.fileName === 'string' ? { fileName: body.fileName } : {}),
  }
}

function completedWriteResponse(
  state: StubState,
  response: ServerResponse,
  write: StubWrite,
  input: { sha256: string },
): void {
  const version = write.versionId === undefined ? undefined : state.versions.get(write.versionId)
  if (version === undefined || version.sha256 !== input.sha256) {
    sendError(response, 409, 'WRITE_ALREADY_COMPLETED', '写入已结束')
    return
  }
  sendJson(response, 200, { version: versionView(version), deduplicated: version.deduplicated })
}

function completeWriteBytes(
  state: StubState,
  response: ServerResponse,
  write: StubWrite,
  input: { sha256: string; fileName?: string },
): void {
  if (write.bytes === undefined) {
    sendError(response, 409, 'WRITE_INCOMPLETE', '对象尚未写入')
    return
  }
  if (sha256(write.bytes) !== input.sha256) {
    sendError(response, 422, 'ASSET_DIGEST_MISMATCH', '对象摘要不匹配')
    return
  }
  const version = createVersion(state, {
    scope: write.scope,
    bytes: write.bytes,
    contentType: write.contentType,
    fileName: input.fileName ?? 'object.bin',
    retentionClass: write.retentionClass,
  })
  write.status = 'completed'
  write.versionId = version.versionId
  state.storedContent.add(version.versionId)
  sendJson(response, 201, { version: versionView(version), deduplicated: version.deduplicated })
}

async function handleWriteComplete(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  write: StubWrite,
  method: string,
): Promise<void> {
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  if (consumeFault(state, 'writeComplete', response)) return
  const input = completeInputOf(await readJson(request))
  if (input === null) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return
  }
  if (write.status === 'completed') {
    completedWriteResponse(state, response, write, input)
    return
  }
  completeWriteBytes(state, response, write, input)
}

export async function handleWriteItem(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  method: string,
): Promise<boolean> {
  const match = /^\/v1\/storage\/write-grants\/([^/]+)\/complete$/u.exec(pathname)
  if (match === null) return false
  const caller = verifyToken(state, request, response, 'storage.write')
  if (caller === null) return true
  const writeId = decodeURIComponent(match[1]!)
  const write = state.writes.get(writeId)
  if (write === undefined || !sameScope(write.scope, caller.scope)) {
    sendError(response, 403, 'RESOURCE_ACCESS_DENIED', '资源不存在或无权访问')
    return true
  }
  await handleWriteComplete(state, request, response, write, method)
  return true
}
