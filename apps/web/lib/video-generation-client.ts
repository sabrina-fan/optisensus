import { modelRequest } from './model-money.ts'
import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseCapabilitiesEnvelope,
  parseModelInvocation,
  type ModelCapability,
} from './model-settings-model.ts'
import { fetchModelCapabilities } from './model-settings-client.ts'
import { parseVideoGenerationOutput, parseVideoRegistrations } from './video-generation-tasks.ts'
import {
  VIDEO_PURPOSE,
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

const DEFAULT_TIMEOUT_MS = 15_000
const SUBMIT_TIMEOUT_MS = 60_000

export class VideoGenerationClientError extends Error {
  override readonly name = 'VideoGenerationClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

function videoTeamBase(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic`
}

function videoProjectBase(workspaceId: string, projectId: string): string {
  return `${videoTeamBase(workspaceId)}/projects/${encodeURIComponent(projectId)}`
}

function videoModelsBase(workspaceId: string): string {
  return `${videoTeamBase(workspaceId)}/models`
}

function requestInit(method: string, body: unknown, timeoutMs: number): RequestInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(timeoutMs),
  }
}

type RequestOutcome = { status: number; payload: JsonRecord }

async function send(
  path: string,
  method: string,
  body: unknown,
  fallback: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<RequestOutcome> {
  let response: Response
  try {
    response = await fetch(path, modelRequest(path, requestInit(method, body, timeoutMs)))
  } catch {
    throw new VideoGenerationClientError('VIDEO_SERVICE_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code =
      payload !== undefined && typeof payload.code === 'string' && payload.code.length > 0
        ? payload.code
        : 'VIDEO_REQUEST_FAILED'
    throw new VideoGenerationClientError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) {
    throw new VideoGenerationClientError('VIDEO_RESPONSE_INVALID', fallback, response.status)
  }
  return { status: response.status, payload }
}

function invalidResponse(status: number): VideoGenerationClientError {
  return new VideoGenerationClientError('VIDEO_RESPONSE_INVALID', '业务服务响应异常，请稍后重试', status)
}

export async function fetchVideoModels(workspaceId: string): Promise<ModelCapability[]> {
  return fetchModelCapabilities(videoModelsBase(workspaceId), VIDEO_PURPOSE)
}

// The common settings parser intentionally projects away generation. Keep it only in IC-008.
export async function fetchVideoCreationModels(workspaceId: string) {
  const { payload, status } = await send(
    videoModelsBase(workspaceId) + '/capabilities?purpose=' + VIDEO_PURPOSE,
    'GET',
    undefined,
    '视频模型读取失败',
  )
  const profiles = parseCapabilitiesEnvelope(payload)
  const raw = payload.profiles
  if (!profiles || !Array.isArray(raw)) throw invalidResponse(status)
  return profiles.map((profile, index) => {
    const fields = asRecord(raw[index])
    return fields && Object.hasOwn(fields, 'generation')
      ? { ...profile, generation: fields.generation }
      : profile
  })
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

export async function fetchVideoAssets(workspaceId: string, projectId: string): Promise<VideoAsset[]> {
  const { status, payload } = await send(
    `${videoProjectBase(workspaceId, projectId)}/assets`,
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
): Promise<VideoPreflightPlan> {
  const { status, payload } = await send(
    `${videoProjectBase(workspaceId, projectId)}/models/generate/preflight`,
    'POST',
    body,
    '视频生成预检失败',
  )
  const plan = parsePreflight(payload)
  if (plan === undefined) throw invalidResponse(status)
  if (!matchingPlan(plan, body))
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
    ...(typeof payload.replayed === 'boolean' ? { replayed: payload.replayed } : {}),
  }
}

export async function submitVideoGeneration(
  workspaceId: string,
  projectId: string,
  body: VideoGenerationRequestBody,
): Promise<VideoSubmitResult> {
  const { status, payload } = await send(
    `${videoProjectBase(workspaceId, projectId)}/models/generate`,
    'POST',
    body,
    '视频生成提交失败',
    SUBMIT_TIMEOUT_MS,
  )
  const parsed = parseGenerationPayload(payload, status, true)
  return {
    invocation: parsed.invocation,
    generation: parsed.generation,
    registered: parsed.registered,
    replayed: parsed.replayed === true,
  }
}

export async function collectVideoGeneration(
  workspaceId: string,
  projectId: string,
  invocationId: string,
): Promise<VideoGenerationResult> {
  const { status, payload } = await send(
    `${videoProjectBase(workspaceId, projectId)}/models/generate/${encodeURIComponent(invocationId)}`,
    'GET',
    undefined,
    '视频生成查单失败',
    SUBMIT_TIMEOUT_MS,
  )
  const parsed = parseGenerationPayload(payload, status, false)
  return {
    invocation: parsed.invocation,
    generation: parsed.generation,
    registered: parsed.registered,
  }
}

export async function fetchVideoReadGrant(
  workspaceId: string,
  projectId: string,
  assetId: string,
  versionId: string,
  purpose: 'preview' | 'transfer',
): Promise<VideoReadGrant> {
  const path = `${videoProjectBase(workspaceId, projectId)}/assets/${encodeURIComponent(assetId)}/versions/${encodeURIComponent(versionId)}/read-grants`
  const { status, payload } = await send(path, 'POST', { purpose }, '视频读取授权失败')
  const grant = asRecord(payload.grant)
  if (
    payload.status !== 'ok' ||
    !grant ||
    typeof grant.url !== 'string' ||
    grant.url.length === 0 ||
    typeof grant.method !== 'string' ||
    typeof grant.expiresAt !== 'string' ||
    typeof grant.purpose !== 'string' ||
    typeof grant.versionId !== 'string'
  ) {
    throw invalidResponse(status)
  }
  return {
    url: grant.url,
    method: grant.method,
    expiresAt: grant.expiresAt,
    purpose: grant.purpose,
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
