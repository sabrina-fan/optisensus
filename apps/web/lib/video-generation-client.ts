import { confirmVideo, parseVideoFee, parseVideoQuote, type VideoWorkbench } from './video-price.ts'
import { send, VideoGenerationClientError } from './video-generation-http.ts'
export { VideoGenerationClientError }
import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  parseCapabilitiesEnvelope,
  parseModelInvocation,
  type ModelCapability,
} from './model-settings-model.ts'
import { deriveVideoPolicy } from './video-generation-model.ts'
import { parseVideoGenerationOutput, parseVideoRegistrations } from './video-generation-tasks.ts'
import { validVideoReadGrant } from './video-read-grant.ts'
import {
  isVideoPurpose,
  type VideoAsset,
  type VideoGenerationOutput,
  type VideoGenerationRequestBody,
  type VideoGenerationResult,
  type VideoPreflightPlan,
  type VideoReadGrant,
  type VideoRegistration,
  type VideoSubmitResult,
  type VideoTaskError,
} from './video-generation-types.ts'

const SUBMIT_TIMEOUT_MS = 60_000

function videoTeamBase(workspaceId: string, wb: VideoWorkbench = 'ic'): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${wb}`
}

function videoProjectBase(workspaceId: string, projectId: string, wb: VideoWorkbench = 'ic'): string {
  return `${videoTeamBase(workspaceId, wb)}/projects/${encodeURIComponent(projectId)}`
}

function videoModelsBase(workspaceId: string, wb: VideoWorkbench = 'ic'): string {
  return `${videoTeamBase(workspaceId, wb)}/models`
}

function invalidResponse(status: number): VideoGenerationClientError {
  return new VideoGenerationClientError('VIDEO_RESPONSE_INVALID', '业务服务响应异常，请稍后重试', status)
}

export { fetchVideoCreationModels as fetchVideoModels }

function selectable(profile: ModelCapability) {
  const { authorized, state, expiresAt } = profile.authorization
  return (
    profile.available &&
    profile.unavailableReason === null &&
    authorized &&
    state === 'active' &&
    (expiresAt === null || Date.parse(expiresAt) > Date.now()) &&
    !!deriveVideoPolicy(profile)
  )
}

// The common settings parser intentionally projects away generation. Keep it only in IC-008.
export async function fetchVideoCreationModels(workspaceId: string, wb: VideoWorkbench = 'ic') {
  const { payload, status } = await send(
    videoModelsBase(workspaceId, wb) + '/capabilities?generation=video',
    'GET',
    undefined,
    '视频模型读取失败',
  )
  const profiles = parseCapabilitiesEnvelope(payload)
  const raw = payload.profiles
  if (!profiles || !Array.isArray(raw)) throw invalidResponse(status)
  const unique = new Map<string, ModelCapability | null>()
  profiles.forEach((profile, index) => {
    const key = profile.profileKey
    const fields = asRecord(raw[index])
    const model =
      fields && Object.hasOwn(fields, 'generation') ? { ...profile, generation: fields.generation } : profile
    unique.set(key, unique.has(key) ? null : model)
  })
  return [...unique.values()].filter((p): p is ModelCapability => p !== null && selectable(p))
}

function assetHeaderValid(record: Record<string, unknown>): boolean {
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.category === 'string' &&
    typeof record.status === 'string'
  )
}

function nonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function versionTextValid(version: Record<string, unknown>): boolean {
  return (
    typeof version.versionId === 'string' &&
    typeof version.contentType === 'string' &&
    typeof version.fileName === 'string' &&
    typeof version.sha256 === 'string'
  )
}

function parseVideoAsset(value: unknown): VideoAsset | undefined {
  const record = asRecord(value)
  if (!record || !assetHeaderValid(record)) return undefined
  const version = asRecord(record.currentVersion)
  if (!version) return undefined
  if (!versionTextValid(version)) return undefined
  if (!nonNegativeInt(version.byteSize) || !positiveInt(version.versionNumber)) return undefined
  return {
    id: record.id as string,
    name: record.name as string,
    category: record.category as string,
    status: record.status as string,
    contentType: version.contentType as string,
    versionId: version.versionId as string,
    fileName: version.fileName as string,
    byteSize: version.byteSize,
    versionNumber: version.versionNumber,
    sha256: version.sha256 as string,
  }
}

export async function fetchVideoAssets(
  workspaceId: string,
  projectId: string,
  wb: VideoWorkbench = 'ic',
): Promise<VideoAsset[]> {
  const { status, payload } = await send(
    `${videoProjectBase(workspaceId, projectId, wb)}/assets`,
    'GET',
    undefined,
    '项目素材列表加载失败',
  )
  if (payload.status !== 'ok' || !Array.isArray(payload.assets)) throw invalidResponse(status)
  const assets: VideoAsset[] = []
  for (const item of payload.assets) {
    const asset = parseVideoAsset(item)
    if (asset) assets.push(asset)
  }
  return assets
}

function parseReferences(value: unknown): VideoPreflightPlan['references'] | undefined {
  if (!Array.isArray(value)) return undefined
  const references: VideoPreflightPlan['references'] = []
  for (const item of value) {
    const record = asRecord(item)
    if (!record) return undefined
    if (
      typeof record.role !== 'string' ||
      typeof record.assetId !== 'string' ||
      typeof record.versionId !== 'string' ||
      typeof record.mediaType !== 'string'
    ) {
      return undefined
    }
    references.push({
      role: record.role,
      assetId: record.assetId,
      versionId: record.versionId,
      mediaType: record.mediaType,
    })
  }
  return references
}

function optionalText(value: unknown) {
  return value === undefined || typeof value === 'string'
}

function preflightShapeValid(payload: JsonRecord, preflight: JsonRecord): boolean {
  return (
    payload.status === 'ok' &&
    typeof preflight.profileKey === 'string' &&
    typeof preflight.configVersion === 'number' &&
    typeof preflight.kind === 'string' &&
    typeof preflight.count === 'number' &&
    optionalText(preflight.aspectRatio) &&
    optionalText(preflight.resolution)
  )
}

function parsePreflight(payload: JsonRecord): VideoPreflightPlan | undefined {
  const preflight = asRecord(payload.preflight)
  if (!preflight || !preflightShapeValid(payload, preflight)) return undefined
  const parameters = asRecord(preflight.parameters)
  if (!parameters) return undefined
  const references = parseReferences(preflight.references)
  if (!references) return undefined
  return {
    profileKey: preflight.profileKey as string,
    configVersion: preflight.configVersion as number,
    kind: preflight.kind as string,
    parameters,
    references,
    ...(typeof preflight.aspectRatio === 'string' ? { aspectRatio: preflight.aspectRatio } : {}),
    ...(typeof preflight.resolution === 'string' ? { resolution: preflight.resolution } : {}),
    count: preflight.count as number,
  }
}

function matchingPlan(plan: VideoPreflightPlan, body: VideoGenerationRequestBody) {
  const refs = body.references ?? []
  return (
    plan.profileKey === body.profileKey &&
    plan.kind === body.kind &&
    plan.count === body.count &&
    plan.aspectRatio === body.aspectRatio &&
    plan.resolution === body.resolution &&
    plan.references.length === refs.length &&
    plan.references.every(
      (r, i) =>
        r.role === refs[i]?.role && r.assetId === refs[i]?.assetId && r.versionId === refs[i]?.versionId,
    ) &&
    Object.entries(body.parameters).every(([key, value]) => plan.parameters[key] === value)
  )
}

export async function preflightVideoGeneration(
  workspaceId: string,
  projectId: string,
  body: VideoGenerationRequestBody,
  wb: VideoWorkbench = 'ic',
): Promise<VideoPreflightPlan> {
  const { status, payload } = await send(
    `${videoProjectBase(workspaceId, projectId, wb)}/models/generate/preflight`,
    'POST',
    body,
    '视频生成预检失败',
  )
  const plan = parsePreflight(payload)
  if (plan === undefined) throw invalidResponse(status)
  const raw = asRecord(payload.preflight)
  const matches =
    JSON.stringify(raw?.shots) === JSON.stringify(body.shots) &&
    JSON.stringify(raw?.sourceDraft) === JSON.stringify(body.sourceDraft)
  if (
    !matches ||
    !matchingPlan(plan, body) ||
    (body.expectedModel && body.expectedModel.configVersion !== plan.configVersion)
  )
    throw new VideoGenerationClientError(
      'VIDEO_PREFLIGHT_CHANGED',
      '预检与当前档案、参数或参考输入不一致，请重新核对',
      status,
    )
  return plan
}

function parseGenerationPayload(
  payload: JsonRecord,
  status: number,
  requireReplayed: boolean,
): VideoGenerationResult & { replayed?: boolean } {
  if (payload.status !== 'ok') throw invalidResponse(status)
  const invocation = parseModelInvocation(payload.invocation)
  const generation: VideoGenerationOutput | null | undefined = parseVideoGenerationOutput(payload.generation)
  const registered: VideoRegistration[] | undefined = parseVideoRegistrations(payload.registered)
  if (!invocation || generation === undefined || !registered) throw invalidResponse(status)
  if (requireReplayed && typeof payload.replayed !== 'boolean') throw invalidResponse(status)
  return {
    invocation,
    generation,
    registered,
    ...(payload.fee !== undefined && { fee: parseVideoFee(payload.fee) }),
    ...(typeof payload.replayed === 'boolean' ? { replayed: payload.replayed } : {}),
  }
}

export function videoPath(workspaceId: string, projectId: string, wb: VideoWorkbench = 'ic') {
  return videoProjectBase(workspaceId, projectId, wb) + '/models/generate'
}
export async function confirmVideoGeneration(path: string, body: VideoGenerationRequestBody) {
  const { payload } = await send(path + '/video/quote', 'POST', body, '视频核价失败')
  return confirmVideo(parseVideoQuote(payload.quote), body.profileKey, body.resolution)
}
export async function submitVideoGeneration(
  path: string,
  body: VideoGenerationRequestBody,
  confirmation: string,
): Promise<VideoSubmitResult> {
  const { status, payload } = await send(
    path,
    'POST',
    { ...body, confirmation },
    '视频生成提交失败',
    SUBMIT_TIMEOUT_MS,
  )
  const parsed = parseGenerationPayload(payload, status, true)
  return { ...parsed, replayed: parsed.replayed === true }
}
export async function recoverVideoGeneration(
  path: string,
  body: { purpose: string; idempotencyKey: string },
): Promise<VideoSubmitResult> {
  if (!isVideoPurpose(body.purpose)) throw invalidResponse(400)
  const { status, payload } = await send(
    path + '/video/recover',
    'POST',
    { operation: body.purpose, idempotencyKey: body.idempotencyKey },
    '原单尚未查到',
    SUBMIT_TIMEOUT_MS,
  )
  const result = parseGenerationPayload(payload, status, true)
  if (result.invocation.purpose !== body.purpose) throw invalidResponse(status)
  return { ...result, replayed: true }
}
export async function collectVideoGeneration(
  workspaceId: string,
  projectId: string,
  invocationId: string,
  wb: VideoWorkbench = 'ic',
  cancel = false,
) {
  const path = videoPath(workspaceId, projectId, wb)
  const { status, payload } = await send(
    path + '/video/' + (cancel ? 'cancel' : 'collect'),
    'POST',
    { invocationId },
    '视频查单失败',
    SUBMIT_TIMEOUT_MS,
  ).catch((error: unknown) => {
    if (cancel || !(error instanceof VideoGenerationClientError) || error.code !== 'VIDEO_ORDER_NOT_FOUND')
      throw error
    return send(
      path + '/' + encodeURIComponent(invocationId),
      'GET',
      undefined,
      '历史视频查单失败',
      SUBMIT_TIMEOUT_MS,
    )
  })
  const result = parseGenerationPayload(payload, status, false)
  if (result.invocation.invocationId !== invocationId) throw invalidResponse(status)
  return result
}
export async function videoHistory(path: string) {
  const { payload, status } = await send(path + '/video/orders', 'GET', undefined, '视频账单读取失败')
  if (!Array.isArray(payload.orders)) throw invalidResponse(status)
  return payload.orders.map((entry) => {
    const row = asRecord(entry)
    if (
      !row ||
      typeof row.taskId !== 'string' ||
      typeof row.model !== 'string' ||
      typeof row.idempotencyKey !== 'string'
    )
      throw invalidResponse(status)
    const operation = row.operation === undefined ? 'media.generate' : row.operation
    if (!isVideoPurpose(operation)) throw invalidResponse(status)
    return {
      taskId: row.taskId,
      cancellable: row.cancellable !== false,
      model: row.model,
      idempotencyKey: row.idempotencyKey,
      fee: parseVideoFee(row.fee),
      invocationId: typeof row.invocationId === 'string' ? row.invocationId : null,
      status: String(row.invocationStatus ?? row.state),
      waitingLogin: waitingForLogin(row),
      operation,
    }
  })
}

export async function fetchVideoReadGrant(
  target: string | { workspaceId: string; workbench: VideoWorkbench },
  projectId: string,
  assetId: string,
  versionId: string,
  purpose: 'preview' | 'transfer',
): Promise<VideoReadGrant> {
  const { workspaceId, workbench: wb } =
    typeof target === 'string' ? { workspaceId: target, workbench: 'ic' as const } : target
  const path = `${videoProjectBase(workspaceId, projectId, wb)}/assets/${encodeURIComponent(assetId)}/versions/${encodeURIComponent(versionId)}/read-grants`
  const { status, payload } = await send(path, 'POST', { purpose }, '视频读取授权失败')
  const grant = payload.grant
  if (
    (status !== 200 && status !== 201) ||
    payload.status !== 'ok' ||
    !validVideoReadGrant(grant, { assetId, versionId, purpose })
  ) {
    throw invalidResponse(status)
  }
  return {
    url: grant.url,
    method: grant.method,
    expiresAt: grant.expiresAt,
    purpose,
    versionId: grant.versionId,
  }
}

export function videoClientErrorOf(
  error: unknown,
  fallback = '请求失败，请稍后重试',
): VideoGenerationClientError {
  if (error instanceof VideoGenerationClientError) return error
  if (error instanceof Error && error.message.length > 0) {
    return new VideoGenerationClientError('VIDEO_REQUEST_FAILED', error.message, 0)
  }
  return new VideoGenerationClientError('VIDEO_REQUEST_FAILED', fallback, 0)
}

export function videoFailureInfoOf(error: unknown): VideoTaskError & { status?: number } {
  const clientError = videoClientErrorOf(error)
  return { code: clientError.code, message: clientError.message, status: clientError.status }
}

function waitingForLogin(row: JsonRecord) {
  return (
    row.cancellable === false &&
    row.statusReason === 'JIMENG_NEED_LOGIN' &&
    (row.invocationStatus === 'pending' || row.invocationStatus === 'running')
  )
}
