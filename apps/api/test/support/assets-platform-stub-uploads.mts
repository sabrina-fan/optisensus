import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { hasMagic, readJson, sendError, sendJson, sha256 } from './assets-platform-stub-http.mts'
import {
  consumeFault,
  createVersion,
  issueUploadGrant,
  revokeUploadGrants,
  sameScope,
  uploadGrantView,
  uploadView,
  versionView,
  verifyToken,
} from './assets-platform-stub-state.mts'
import type { StubState, StubUpload } from './assets-platform-stub-types.mts'

type CreateInput = {
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: 'temp' | 'original' | 'result'
}

function createInputOf(body: Record<string, unknown> | null): CreateInput | null {
  if (body === null) return null
  const { fileName, contentType, byteSize, retentionClass } = body
  if (typeof fileName !== 'string' || typeof contentType !== 'string') return null
  if (typeof byteSize !== 'number' || !Number.isSafeInteger(byteSize) || byteSize <= 0) return null
  return {
    fileName,
    contentType,
    byteSize,
    retentionClass:
      retentionClass === 'temp' || retentionClass === 'result' || retentionClass === 'original'
        ? retentionClass
        : 'original',
  }
}

export async function handleUploadsCollection(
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
  const input = createInputOf(await readJson(request))
  if (input === null) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return
  }
  if (consumeFault(state, 'upload', response)) return
  const upload: StubUpload = {
    uploadId: `upl_${randomUUID()}`,
    scope: caller.scope,
    status: 'pending',
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    retentionClass: input.retentionClass,
    partSizeBytes: state.partSizeBytes,
    partCount: Math.ceil(input.byteSize / state.partSizeBytes),
    parts: new Map(),
    expiresAt: Date.now() + 900_000,
  }
  state.uploads.set(upload.uploadId, upload)
  const grant = issueUploadGrant(state, upload, false)
  sendJson(response, 201, { upload: { ...uploadView(upload), uploadGrant: uploadGrantView(grant, request) } })
}

function sendUploadWithGrant(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  upload: StubUpload,
  status: number,
): void {
  const grant = issueUploadGrant(state, upload)
  sendJson(response, status, {
    upload: { ...uploadView(upload), uploadGrant: uploadGrantView(grant, request) },
  })
}

function completeFields(body: Record<string, unknown> | null): { sha256: string; byteSize: number } | null {
  if (body === null || typeof body.sha256 !== 'string' || typeof body.byteSize !== 'number') return null
  return { sha256: body.sha256, byteSize: body.byteSize }
}

function assembledBytes(
  upload: StubUpload,
  expected: { sha256: string; byteSize: number },
  response: ServerResponse,
): Buffer | null {
  if (expected.byteSize !== upload.byteSize) {
    sendError(response, 422, 'ASSET_SIZE_MISMATCH', '对象大小不匹配')
    return null
  }
  const chunks: Buffer[] = []
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const part = upload.parts.get(partNumber)
    if (part === undefined) {
      sendError(response, 409, 'UPLOAD_INCOMPLETE', '上传分片不完整')
      return null
    }
    chunks.push(part)
  }
  const assembled = Buffer.concat(chunks)
  if (assembled.length !== upload.byteSize) {
    sendError(response, 422, 'ASSET_SIZE_MISMATCH', '对象大小不匹配')
    return null
  }
  if (sha256(assembled) !== expected.sha256) {
    sendError(response, 422, 'ASSET_DIGEST_MISMATCH', '对象摘要不匹配')
    return null
  }
  if (!hasMagic(upload.contentType, assembled)) {
    sendError(response, 422, 'ASSET_CONTENT_INVALID', '对象格式与声明类型不符')
    return null
  }
  return assembled
}

function completeUpload(
  state: StubState,
  response: ServerResponse,
  upload: StubUpload,
  expected: { sha256: string; byteSize: number },
): void {
  if (upload.status === 'ready' && upload.versionId !== undefined) {
    const existing = state.versions.get(upload.versionId)!
    sendJson(response, 200, { version: versionView(existing), deduplicated: existing.deduplicated })
    return
  }
  const assembled = assembledBytes(upload, expected, response)
  if (assembled === null) return
  const version = createVersion(state, {
    scope: upload.scope,
    bytes: assembled,
    contentType: upload.contentType,
    fileName: upload.fileName,
    retentionClass: upload.retentionClass,
  })
  upload.status = 'ready'
  upload.versionId = version.versionId
  revokeUploadGrants(state, upload.uploadId)
  sendJson(response, 201, { version: versionView(version), deduplicated: version.deduplicated })
}

async function handleUploadGrant(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  upload: StubUpload,
  method: string,
): Promise<void> {
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  await readJson(request)
  if (upload.status !== 'pending') {
    sendError(response, 409, 'UPLOAD_NOT_PENDING', '上传会话已结束')
    return
  }
  sendUploadWithGrant(state, request, response, upload, 200)
}

async function handleUploadComplete(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  upload: StubUpload,
  method: string,
): Promise<void> {
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  if (consumeFault(state, 'complete', response)) return
  const expected = completeFields(await readJson(request))
  if (expected === null) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return
  }
  completeUpload(state, response, upload, expected)
}

export async function handleUploadItem(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  method: string,
): Promise<boolean> {
  const match = /^\/v1\/storage\/uploads\/([^/]+)(?:\/(grant|complete))?$/u.exec(pathname)
  if (match === null) return false
  const uploadId = decodeURIComponent(match[1]!)
  const action = match[2]
  const requiredScope = action === undefined ? 'storage.read' : 'storage.write'
  const caller = verifyToken(state, request, response, requiredScope)
  if (caller === null) return true
  const upload = state.uploads.get(uploadId)
  if (upload === undefined || !sameScope(upload.scope, caller.scope)) {
    sendError(response, 403, 'RESOURCE_ACCESS_DENIED', '资源不存在或无权访问')
    return true
  }
  if (action === undefined) {
    if (method !== 'GET') sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    else sendJson(response, 200, { upload: uploadView(upload) })
    return true
  }
  if (action === 'grant') await handleUploadGrant(state, request, response, upload, method)
  else await handleUploadComplete(state, request, response, upload, method)
  return true
}
