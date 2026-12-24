import type {
  RemakeBasis,
  RemakeFailure,
  RemakeFrame,
  RemakeFrameError,
  RemakeImportOutcome,
  RemakePoint,
  RemakeProbe,
  RemakeProjectOption,
  RemakeProjects,
  RemakeReference,
  RemakeResult,
} from './remake-types.ts'

export type * from './remake-types.ts'

type FetchReply =
  | { ok: true; status: number; payload: Record<string, unknown> }
  | { ok: false; error: RemakeFailure }

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nullableText(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function redirectForFailure(failure: RemakeFailure): void {
  if (typeof window === 'undefined') return
  if (failure.status === 401) {
    window.location.assign('/login')
    return
  }
  if (failure.status === 403 && failure.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.location.assign('/change-password')
  }
}

function failureOf(
  status: number,
  payload: Record<string, unknown> | undefined,
  fallbackMessage = '视频复刻请求失败，请稍后重试',
): RemakeFailure {
  const failure: RemakeFailure = {
    status,
    code: text(payload?.code) ?? 'REMAKE_REQUEST_FAILED',
    message: text(payload?.message) ?? fallbackMessage,
  }
  const reason = text(payload?.reason)
  if (reason !== undefined) failure.reason = reason
  redirectForFailure(failure)
  return failure
}

async function readPayload(response: Response): Promise<Record<string, unknown> | undefined> {
  const raw = await response.text().catch(() => '')
  if (raw.length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return asRecord(parsed)
  } catch {
    return undefined
  }
}

function networkFailure(): { ok: false; error: RemakeFailure } {
  return {
    ok: false,
    error: { status: 0, code: 'REMAKE_NETWORK_ERROR', message: '网络异常，请稍后重试' },
  }
}

function invalidResponse(status: number): { ok: false; error: RemakeFailure } {
  return {
    ok: false,
    error: {
      status,
      code: 'REMAKE_RESPONSE_INVALID',
      message: '视频复刻响应异常，请稍后重试',
    },
  }
}

async function requestJson(path: string, init: RequestInit = {}): Promise<FetchReply> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers,
    })
  } catch {
    return networkFailure()
  }
  const payload = await readPayload(response)
  if (!response.ok) return { ok: false, error: failureOf(response.status, payload) }
  if (!payload) return invalidResponse(response.status)
  return { ok: true, status: response.status, payload }
}

function parsePoint(value: unknown): RemakePoint | undefined {
  const point = asRecord(value)
  if (!point) return undefined
  const pts = finiteNumber(point.pts)
  const timeBaseNumerator = finiteNumber(point.timeBaseNumerator)
  const timeBaseDenominator = finiteNumber(point.timeBaseDenominator)
  if (pts === undefined || timeBaseNumerator === undefined || timeBaseDenominator === undefined) {
    return undefined
  }
  return { pts, timeBaseNumerator, timeBaseDenominator }
}

function parseProbe(value: unknown): RemakeProbe | undefined {
  const probe = asRecord(value)
  if (!probe) return undefined
  const assetVersionId = text(probe.assetVersionId)
  const sourceObjectVersion = text(probe.sourceObjectVersion)
  const videoCodec = text(probe.videoCodec)
  const formatName = text(probe.formatName)
  if (!assetVersionId || !sourceObjectVersion || !videoCodec || !formatName) return undefined
  if (typeof probe.endConfirmed !== 'boolean' || typeof probe.hasAudio !== 'boolean') return undefined
  const numericKeys = [
    'width',
    'height',
    'codedWidth',
    'codedHeight',
    'rotation',
    'firstPts',
    'durationPts',
    'timeBaseNumerator',
    'timeBaseDenominator',
    'frameRateNumerator',
    'frameRateDenominator',
  ] as const
  const numbers: Record<string, number> = {}
  for (const key of numericKeys) {
    const value = finiteNumber(probe[key])
    if (value === undefined) return undefined
    numbers[key] = value
  }
  if (probe.endReason !== undefined && typeof probe.endReason !== 'string') return undefined
  if (probe.audioCodec !== undefined && typeof probe.audioCodec !== 'string') return undefined
  return {
    assetVersionId,
    sourceObjectVersion,
    width: numbers.width!,
    height: numbers.height!,
    codedWidth: numbers.codedWidth!,
    codedHeight: numbers.codedHeight!,
    rotation: numbers.rotation!,
    firstPts: numbers.firstPts!,
    durationPts: numbers.durationPts!,
    timeBaseNumerator: numbers.timeBaseNumerator!,
    timeBaseDenominator: numbers.timeBaseDenominator!,
    frameRateNumerator: numbers.frameRateNumerator!,
    frameRateDenominator: numbers.frameRateDenominator!,
    endConfirmed: probe.endConfirmed,
    ...(probe.endReason === undefined ? {} : { endReason: probe.endReason }),
    hasAudio: probe.hasAudio,
    videoCodec,
    ...(probe.audioCodec === undefined ? {} : { audioCodec: probe.audioCodec }),
    formatName,
  }
}

function parseReference(value: unknown): RemakeReference | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const id = text(record.id)
  const assetId = text(record.assetId)
  const sourceVersionId = text(record.sourceVersionId)
  const sourceObjectVersion = text(record.sourceObjectVersion)
  const sha256 = text(record.sha256)
  const contentType = text(record.contentType)
  const fileName = text(record.fileName)
  const createdAt = text(record.createdAt)
  const byteSize = finiteNumber(record.byteSize)
  const durationSeconds = nullableText(record.durationSeconds)
  const probe = parseProbe(record.probe)
  if (
    !id ||
    !assetId ||
    !sourceVersionId ||
    !sourceObjectVersion ||
    !sha256 ||
    !contentType ||
    !fileName ||
    !createdAt ||
    byteSize === undefined ||
    durationSeconds === undefined ||
    !probe
  ) {
    return undefined
  }
  return {
    id,
    assetId,
    sourceVersionId,
    sourceObjectVersion,
    sha256,
    byteSize,
    contentType,
    fileName,
    durationSeconds,
    probe,
    createdAt,
  }
}

function parseBasis(value: unknown): RemakeBasis | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const output = asRecord(record.output)
  const selection = asRecord(record.selection)
  const point = parsePoint(selection?.point)
  const actual = parsePoint(record.actual)
  if (!output || !selection || selection.strategy !== 'timestamp' || !point || !actual) return undefined
  const sourceVersionId = text(record.sourceVersionId)
  const sourceObjectVersion = text(record.sourceObjectVersion)
  const sourceSha256 = text(record.sourceSha256)
  const requestedSeconds = text(record.requestedSeconds)
  const pointSeconds = text(record.pointSeconds)
  const durationSeconds = text(record.durationSeconds)
  const frameDurationSeconds = text(record.frameDurationSeconds)
  const actualSeconds = text(record.actualSeconds)
  const outputContentType = text(output.contentType)
  const outputSha256 = text(output.sha256)
  const outputObjectVersion = text(output.objectVersion)
  const sourceByteSize = finiteNumber(record.sourceByteSize)
  const sourceWidth = finiteNumber(record.sourceWidth)
  const sourceHeight = finiteNumber(record.sourceHeight)
  const outputByteSize = finiteNumber(output.byteSize)
  const outputWidth = finiteNumber(output.width)
  const outputHeight = finiteNumber(output.height)
  if (
    !sourceVersionId ||
    !sourceObjectVersion ||
    !sourceSha256 ||
    requestedSeconds === undefined ||
    pointSeconds === undefined ||
    durationSeconds === undefined ||
    frameDurationSeconds === undefined ||
    actualSeconds === undefined ||
    !outputContentType ||
    !outputSha256 ||
    !outputObjectVersion ||
    sourceByteSize === undefined ||
    sourceWidth === undefined ||
    sourceHeight === undefined ||
    outputByteSize === undefined ||
    outputWidth === undefined ||
    outputHeight === undefined
  ) {
    return undefined
  }
  return {
    sourceVersionId,
    sourceObjectVersion,
    sourceSha256,
    sourceByteSize,
    sourceWidth,
    sourceHeight,
    requestedSeconds,
    pointSeconds,
    durationSeconds,
    frameDurationSeconds,
    selection: { strategy: 'timestamp', point },
    actual,
    actualSeconds,
    output: {
      contentType: outputContentType,
      sha256: outputSha256,
      byteSize: outputByteSize,
      objectVersion: outputObjectVersion,
      width: outputWidth,
      height: outputHeight,
    },
  }
}

function parseFrameError(value: unknown): RemakeFrameError | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const code = text(record.code)
  const message = text(record.message)
  if (!code || !message) return undefined
  if (record.reason !== undefined && typeof record.reason !== 'string') return undefined
  return {
    code,
    message,
    ...(record.reason === undefined ? {} : { reason: record.reason as string }),
  }
}

function parseFrame(value: unknown): RemakeFrame | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const id = text(record.id)
  const referenceId = text(record.referenceId)
  const requestKey = text(record.requestKey)
  const status = record.status
  const requestedSeconds = text(record.requestedSeconds)
  const pointSeconds = nullableText(record.pointSeconds)
  const durationSeconds = nullableText(record.durationSeconds)
  const taskId = text(record.taskId)
  const intentKey = text(record.intentKey)
  const taskStatus = text(record.taskStatus)
  const executionId = nullableText(record.executionId)
  const usageId = nullableText(record.usageId)
  const createdAt = text(record.createdAt)
  const updatedAt = text(record.updatedAt)
  const verifiedAt = nullableText(record.verifiedAt)
  const error = parseFrameError(record.error)
  const basis = record.basis === null ? null : parseBasis(record.basis)
  if (
    !id ||
    !referenceId ||
    !requestKey ||
    (status !== 'pending' && status !== 'ready' && status !== 'rejected') ||
    requestedSeconds === undefined ||
    pointSeconds === undefined ||
    durationSeconds === undefined ||
    !taskId ||
    !intentKey ||
    !taskStatus ||
    executionId === undefined ||
    usageId === undefined ||
    !createdAt ||
    !updatedAt ||
    verifiedAt === undefined ||
    error === undefined ||
    basis === undefined
  ) {
    return undefined
  }
  return {
    id,
    referenceId,
    requestKey,
    status,
    requestedSeconds,
    pointSeconds,
    durationSeconds,
    selection: record.selection,
    taskId,
    intentKey,
    taskStatus,
    executionId,
    usageId,
    error,
    basis,
    createdAt,
    updatedAt,
    verifiedAt,
  }
}

function remakeBase(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects/${encodeURIComponent(projectId)}/remake-references`
}

function projectsPath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects`
}

function parseProjects(payload: Record<string, unknown>, status: number): RemakeResult<RemakeProjects> {
  if (payload.status !== 'ok' || typeof payload.canWrite !== 'boolean' || !Array.isArray(payload.projects)) {
    return invalidResponse(status)
  }
  const projects: RemakeProjectOption[] = []
  for (const item of payload.projects) {
    const record = asRecord(item)
    if (!record) return invalidResponse(status)
    const id = text(record.id)
    const name = text(record.name)
    const updatedAt = text(record.updatedAt)
    if (!id || !name || !updatedAt || typeof record.canWrite !== 'boolean') {
      return invalidResponse(status)
    }
    projects.push({ id, name, updatedAt, canWrite: record.canWrite })
  }
  return { ok: true, status, value: { canWrite: payload.canWrite, projects } }
}

export async function listRemakeProjects(workspaceId: string): Promise<RemakeResult<RemakeProjects>> {
  const reply = await requestJson(projectsPath(workspaceId))
  if (!reply.ok) return reply
  return parseProjects(reply.payload, reply.status)
}

function parseReferences(payload: Record<string, unknown>, status: number): RemakeResult<RemakeReference[]> {
  if (payload.status !== 'ok' || !Array.isArray(payload.references)) return invalidResponse(status)
  const references: RemakeReference[] = []
  for (const item of payload.references) {
    const reference = parseReference(item)
    if (!reference) return invalidResponse(status)
    references.push(reference)
  }
  return { ok: true, status, value: references }
}

export async function listReferences(
  workspaceId: string,
  projectId: string,
): Promise<RemakeResult<RemakeReference[]>> {
  const reply = await requestJson(remakeBase(workspaceId, projectId))
  if (!reply.ok) return reply
  return parseReferences(reply.payload, reply.status)
}

export async function importReference(
  workspaceId: string,
  projectId: string,
  input: { assetId: string; versionId: string },
): Promise<RemakeResult<RemakeImportOutcome>> {
  const reply = await requestJson(remakeBase(workspaceId, projectId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok') return invalidResponse(reply.status)
  const reference = parseReference(reply.payload.reference)
  if (!reference || typeof reply.payload.replayed !== 'boolean') return invalidResponse(reply.status)
  return {
    ok: true,
    status: reply.status,
    value: { reference, replayed: reply.payload.replayed },
  }
}

export async function listFrames(
  workspaceId: string,
  projectId: string,
  referenceId: string,
): Promise<RemakeResult<RemakeFrame[]>> {
  const reply = await requestJson(
    `${remakeBase(workspaceId, projectId)}/${encodeURIComponent(referenceId)}/frames`,
  )
  if (!reply.ok) return reply
  if (reply.payload.status !== 'ok' || !Array.isArray(reply.payload.frames)) {
    return invalidResponse(reply.status)
  }
  const frames: RemakeFrame[] = []
  for (const item of reply.payload.frames) {
    const frame = parseFrame(item)
    if (!frame) return invalidResponse(reply.status)
    frames.push(frame)
  }
  return { ok: true, status: reply.status, value: frames }
}

function parseFrameReply(payload: Record<string, unknown>, status: number): RemakeResult<RemakeFrame> {
  if (payload.status !== 'ok') return invalidResponse(status)
  const frame = parseFrame(payload.frame)
  return frame ? { ok: true, status, value: frame } : invalidResponse(status)
}

export async function createFrame(
  workspaceId: string,
  projectId: string,
  referenceId: string,
  input: { timeSeconds: string; requestKey?: string },
): Promise<RemakeResult<RemakeFrame>> {
  const reply = await requestJson(
    `${remakeBase(workspaceId, projectId)}/${encodeURIComponent(referenceId)}/frames`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!reply.ok) return reply
  return parseFrameReply(reply.payload, reply.status)
}

export async function reconcileFrame(
  workspaceId: string,
  projectId: string,
  referenceId: string,
  frameId: string,
): Promise<RemakeResult<RemakeFrame>> {
  const reply = await requestJson(
    `${remakeBase(workspaceId, projectId)}/${encodeURIComponent(referenceId)}/frames/${encodeURIComponent(frameId)}/reconcile`,
    { method: 'POST' },
  )
  if (!reply.ok) return reply
  return parseFrameReply(reply.payload, reply.status)
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  const view = new Uint8Array(digest)
  return Array.from(view, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

type UploadTicket = {
  uploadId: string
  partSizeBytes: number
  partCount: number
  grantUrl: string
}

function parseUploadTicket(payload: Record<string, unknown>, status: number): RemakeResult<UploadTicket> {
  if (payload.status !== 'ok') return invalidResponse(status)
  const upload = asRecord(payload.upload)
  const grant = asRecord(upload?.uploadGrant)
  const uploadId = text(upload?.uploadId)
  const partSizeBytes = finiteNumber(upload?.partSizeBytes)
  const partCount = finiteNumber(upload?.partCount)
  const grantUrl = text(grant?.url)
  if (
    !uploadId ||
    partSizeBytes === undefined ||
    partSizeBytes <= 0 ||
    partCount === undefined ||
    partCount <= 0 ||
    !grantUrl ||
    grant?.method !== 'PUT'
  ) {
    return invalidResponse(status)
  }
  return { ok: true, status, value: { uploadId, partSizeBytes, partCount, grantUrl } }
}

function uploadStageFailure(
  status: number,
  payload: Record<string, unknown> | undefined,
  fallback: string,
): RemakeResult<never> {
  return {
    ok: false,
    error: {
      status,
      code: text(payload?.code) ?? 'REMAKE_UPLOAD_FAILED',
      message: text(payload?.message) ?? fallback,
    },
  }
}

async function putUploadParts(
  ticket: UploadTicket,
  bytes: Uint8Array,
  contentType: string,
): Promise<RemakeResult<null>> {
  for (let partNumber = 1; partNumber <= ticket.partCount; partNumber += 1) {
    const offset = (partNumber - 1) * ticket.partSizeBytes
    const part = bytes.slice(offset, offset + ticket.partSizeBytes)
    const separator = ticket.grantUrl.includes('?') ? '&' : '?'
    let response: Response
    try {
      response = await fetch(`${ticket.grantUrl}${separator}partNumber=${partNumber}`, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: part as unknown as BodyInit,
        credentials: 'omit',
      })
    } catch {
      return uploadStageFailure(0, undefined, '参考片分片上传失败，请检查网络后重试')
    }
    if (!response.ok) {
      const payload = await readPayload(response)
      return uploadStageFailure(response.status, payload, '参考片分片上传失败，请重试')
    }
  }
  return { ok: true, status: 200, value: null }
}

export async function uploadReferenceVideo(
  workspaceId: string,
  projectId: string,
  file: File,
): Promise<RemakeResult<RemakeImportOutcome>> {
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch {
    return {
      ok: false,
      error: { status: 0, code: 'REMAKE_FILE_READ_FAILED', message: '读取参考片文件失败' },
    }
  }
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      error: { status: 0, code: 'REMAKE_FILE_EMPTY', message: '参考片文件为空，请重新选择' },
    }
  }
  const contentType = file.type.trim() || 'video/mp4'
  let sha256: string
  try {
    sha256 = await sha256Hex(bytes)
  } catch {
    return {
      ok: false,
      error: { status: 0, code: 'REMAKE_HASH_FAILED', message: '计算参考片摘要失败' },
    }
  }
  const assetsBase = `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects/${encodeURIComponent(projectId)}/assets`
  const started = await requestJson(`${assetsBase}/uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: file.name, contentType, byteSize: bytes.byteLength }),
  })
  if (!started.ok) return started
  const ticket = parseUploadTicket(started.payload, started.status)
  if (!ticket.ok) return ticket
  const uploaded = await putUploadParts(ticket.value, bytes, contentType)
  if (!uploaded.ok) return uploaded
  const completed = await requestJson(
    `${assetsBase}/uploads/${encodeURIComponent(ticket.value.uploadId)}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sha256,
        name: file.name,
        category: 'video',
        purpose: 'reference',
      }),
    },
  )
  if (!completed.ok) return completed
  const asset = asRecord(completed.payload.asset)
  const version = asRecord(completed.payload.version) ?? asRecord(asset?.currentVersion)
  const assetId = text(asset?.id)
  const versionId = text(version?.versionId)
  if (completed.payload.status !== 'ok' || !assetId || !versionId) {
    return invalidResponse(completed.status)
  }
  return importReference(workspaceId, projectId, { assetId, versionId })
}
