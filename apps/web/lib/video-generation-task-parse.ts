import { resolutionPattern } from './video-generation-policy.ts'
import { asRecord } from './identity-client.ts'
import { parseModelInvocation, type ModelInvocation } from './model-settings-model.ts'
import {
  isVideoPurpose,
  VIDEO_REFERENCE_ROLES,
  type VideoGenerationArtifact,
  type VideoGenerationOutput,
  type VideoGenerationReference,
  type VideoGenerationRequestBody,
  type VideoRegisteredVersion,
  type VideoRegistration,
  type VideoTaskError,
  type VideoTaskRecord,
  type VideoTaskStatus,
} from './video-generation-types.ts'

const TASK_STATUSES: readonly VideoTaskStatus[] = [
  'submitting',
  'pending',
  'succeeded',
  'failed',
  'recovering',
  'cancelled',
]

function isText(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

function isIntegerBetween(value: unknown, low: number, high: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= low &&
    (high === Number.POSITIVE_INFINITY || value <= high)
  )
}

function isPositiveInt(value: unknown): value is number {
  return isIntegerBetween(value, 1, Number.POSITIVE_INFINITY)
}

function isNonNegativeInt(value: unknown): value is number {
  return isIntegerBetween(value, 0, Number.POSITIVE_INFINITY)
}

function isVideoReferenceRole(value: string): boolean {
  return (VIDEO_REFERENCE_ROLES as readonly string[]).includes(value)
}

function parseReference(value: unknown): VideoGenerationReference | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (!isText(record.role, 64) || !isVideoReferenceRole(record.role)) return undefined
  if (!isText(record.assetId, 128) || !isText(record.versionId, 128)) return undefined
  return {
    role: record.role as VideoGenerationReference['role'],
    assetId: record.assetId,
    versionId: record.versionId,
  }
}

function parseReferences(value: unknown): VideoGenerationReference[] | undefined {
  if (!Array.isArray(value)) return undefined
  const parsed: VideoGenerationReference[] = []
  for (const item of value) {
    const reference = parseReference(item)
    if (!reference) return undefined
    parsed.push(reference)
  }
  return parsed
}

function requestHeaderValid(
  record: Record<string, unknown>,
): record is Record<string, unknown> &
  Pick<VideoGenerationRequestBody, 'purpose' | 'profileKey' | 'idempotencyKey' | 'kind'> {
  return (
    isVideoPurpose(record.purpose) &&
    record.kind === 'video' &&
    isText(record.profileKey, 128) &&
    isText(record.idempotencyKey, 128)
  )
}

function requestOptionsValid(record: Record<string, unknown>): boolean {
  return (
    isIntegerBetween(record.count, 1, 10) &&
    (record.resolution === undefined ||
      (typeof record.resolution === 'string' && resolutionPattern.test(record.resolution))) &&
    (record.aspectRatio === undefined || isText(record.aspectRatio, 16))
  )
}

function validDraft(record: Record<string, unknown>, source: ReturnType<typeof asRecord>) {
  return (
    sourceIdentity(source) &&
    pinned(record.expectedModel).expectedModel &&
    record.resolution === '1080p' &&
    record.count === 1 &&
    !record.aspectRatio &&
    Object.keys(asRecord(record.parameters) ?? {}).length === 0 &&
    !(Array.isArray(record.references) && record.references.length)
  )
}
function parseRequest(value: unknown): VideoGenerationRequestBody | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (!requestHeaderValid(record) || !requestOptionsValid(record)) return undefined
  const parameters = asRecord(record.parameters)
  if (!parameters) return undefined
  let references: VideoGenerationReference[] | undefined
  if (record.references !== undefined) {
    references = parseReferences(record.references)
    if (references === undefined) return undefined
  }
  const advanced = readControls(record)
  if (!advanced) return
  return {
    ...advanced,
    purpose: record.purpose,
    profileKey: record.profileKey,
    ...pinned(record.expectedModel),
    idempotencyKey: record.idempotencyKey,
    parameters,
    kind: 'video',
    count: record.count as number,
    ...requestSize(record),
    ...(references === undefined ? {} : { references }),
  }
}

function artifactIdentityValid(record: Record<string, unknown>): boolean {
  return (
    isNonNegativeInt(record.index) &&
    isText(record.platformVersionId, 128) &&
    isText(record.digest, 128) &&
    isText(record.mediaType, 128) &&
    isPositiveInt(record.byteSize) &&
    isPositiveInt(record.width) &&
    isPositiveInt(record.height)
  )
}

function parseArtifact(value: unknown): VideoGenerationArtifact | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (!artifactIdentityValid(record)) return undefined
  if (record.durationMs !== undefined && !isPositiveInt(record.durationMs)) return undefined
  return {
    index: record.index as number,
    platformVersionId: record.platformVersionId as string,
    digest: record.digest as string,
    mediaType: record.mediaType as string,
    byteSize: record.byteSize as number,
    width: record.width as number,
    height: record.height as number,
    ...(record.durationMs === undefined ? {} : { durationMs: record.durationMs as number }),
  }
}

function parseArtifactList(value: unknown): VideoGenerationArtifact[] | undefined {
  if (!Array.isArray(value)) return undefined
  const artifacts: VideoGenerationArtifact[] = []
  for (const item of value) {
    const artifact = parseArtifact(item)
    if (!artifact) return undefined
    artifacts.push(artifact)
  }
  return artifacts
}

export function parseVideoGenerationOutput(value: unknown): VideoGenerationOutput | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record || !isText(record.kind, 32)) return undefined
  const artifacts = parseArtifactList(record.artifacts)
  if (artifacts === undefined) return undefined
  return { kind: record.kind, artifacts }
}

function registeredVersionValid(record: Record<string, unknown>): boolean {
  return (
    isText(record.versionId, 128) &&
    isText(record.sha256, 128) &&
    isText(record.contentType, 128) &&
    isText(record.fileName, 256) &&
    isText(record.createdAt, 64) &&
    isPositiveInt(record.byteSize) &&
    isPositiveInt(record.versionNumber)
  )
}

function parseRegisteredVersion(value: unknown): VideoRegisteredVersion | undefined {
  const record = asRecord(value)
  if (!record || !registeredVersionValid(record)) return undefined
  return {
    versionId: record.versionId as string,
    sha256: record.sha256 as string,
    byteSize: record.byteSize as number,
    contentType: record.contentType as string,
    fileName: record.fileName as string,
    versionNumber: record.versionNumber as number,
    createdAt: record.createdAt as string,
  }
}

function parseRegistration(value: unknown): VideoRegistration | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (!isNonNegativeInt(record.index)) return undefined
  if (!isText(record.assetId, 128) || !isText(record.assetName, 200)) return undefined
  const version = parseRegisteredVersion(record.version)
  if (!version) return undefined
  return { index: record.index, assetId: record.assetId, assetName: record.assetName, version }
}

export function parseVideoRegistrations(value: unknown): VideoRegistration[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: VideoRegistration[] = []
  for (const item of value) {
    const registration = parseRegistration(item)
    if (!registration) return undefined
    result.push(registration)
  }
  return result
}

function parseTaskError(value: unknown): VideoTaskError | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record || !isText(record.code, 128) || typeof record.message !== 'string') return undefined
  return { code: record.code, message: record.message.slice(0, 300) }
}

function parseInvocation(value: unknown): ModelInvocation | null | undefined {
  if (value === null) return null
  return parseModelInvocation(value)
}

function taskIdentityValid(record: Record<string, unknown>): boolean {
  return (
    isText(record.id, 128) &&
    isText(record.idempotencyKey, 128) &&
    isText(record.createdAt, 64) &&
    isText(record.updatedAt, 64) &&
    isText(record.profileDisplayName, 100)
  )
}

function taskStatusOf(value: unknown): VideoTaskStatus | undefined {
  if (typeof value !== 'string') return undefined
  if (!(TASK_STATUSES as readonly string[]).includes(value)) return undefined
  return value as VideoTaskStatus
}

type ParsedTaskParts = {
  request: VideoGenerationRequestBody
  invocation: ModelInvocation | null
  generation: VideoGenerationOutput | null
  registered: VideoRegistration[]
  error: VideoTaskError | null
}

function parseTaskParts(record: Record<string, unknown>): ParsedTaskParts | undefined {
  const request = parseRequest(record.request)
  const invocation = parseInvocation(record.invocation)
  const generation = parseVideoGenerationOutput(record.generation)
  const registered = parseVideoRegistrations(record.registered)
  const error = parseTaskError(record.error)
  if (!request || invocation === undefined || generation === undefined) return undefined
  if (!registered || error === undefined) return undefined
  return { request, invocation, generation, registered, error }
}

function parseTask(value: unknown): VideoTaskRecord | undefined {
  const record = asRecord(value)
  if (!record || !taskIdentityValid(record) || typeof record.replayed !== 'boolean') return undefined
  const status = taskStatusOf(record.status)
  if (status === undefined) return undefined
  const parts = parseTaskParts(record)
  if (!parts) return undefined
  if (parts.request.idempotencyKey !== record.idempotencyKey) return undefined
  return {
    id: record.id as string,
    idempotencyKey: record.idempotencyKey,
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
    status,
    ...(typeof record.provider === 'string' ? { provider: record.provider } : {}),
    profileDisplayName: record.profileDisplayName as string,
    request: parts.request,
    replayed: record.replayed,
    invocation: parts.invocation,
    generation: parts.generation,
    registered: parts.registered,
    error: parts.error,
  }
}

export function parseVideoTasks(raw: string | null): VideoTaskRecord[] {
  if (raw === null || raw.length === 0) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const tasks: VideoTaskRecord[] = []
  for (const item of parsed) {
    const task = parseTask(item)
    if (task) tasks.push(task)
  }
  return tasks
}

function pinned(value: unknown) {
  const r = asRecord(value)
  return r && typeof r.modelId === 'string' && typeof r.configVersion === 'number'
    ? { expectedModel: { modelId: r.modelId, configVersion: r.configVersion } }
    : {}
}

function readControls(record: Record<string, unknown>) {
  if (record.elements !== undefined) {
    const elements = readVideoElements(record.elements)
    if (
      !elements ||
      record.shots !== undefined ||
      record.sourceDraft !== undefined ||
      !pinned(record.expectedModel).expectedModel
    )
      return
    return { elements }
  }
  if (record.shots !== undefined) return restoredShots(record)
  const source = asRecord(record.sourceDraft)
  if (record.sourceDraft !== undefined && !validDraft(record, source)) return
  return {
    ...(source && {
      sourceDraft: {
        invocationId: source.invocationId as string,
        platformVersionId: source.platformVersionId as string,
      },
    }),
  }
}

function sourceIdentity(source: ReturnType<typeof asRecord>) {
  return (
    source &&
    Object.keys(source).length === 2 &&
    isText(source.invocationId, 128) &&
    isText(source.platformVersionId, 128)
  )
}

function requestSize(record: Record<string, unknown>) {
  return {
    ...(typeof record.resolution === 'string' ? { resolution: record.resolution } : {}),
    ...(record.aspectRatio === undefined ? {} : { aspectRatio: record.aspectRatio as string }),
  }
}

function restoredShots(record: Record<string, unknown>) {
  if (
    record.sourceDraft !== undefined ||
    !pinned(record.expectedModel).expectedModel ||
    !Array.isArray(record.shots) ||
    !record.shots.length
  )
    return
  const shots = []
  for (const item of record.shots) {
    const row = readShot(item)
    if (!row) return
    shots.push({ prompt: row.prompt, durationSec: row.durationSec })
  }
  if (shots.reduce((total, s) => total + s.durationSec, 0) !== asRecord(record.parameters)?.durationSec)
    return
  return { shots }
}

function readShot(item: unknown) {
  const row = asRecord(item)
  if (
    !row ||
    Object.keys(row).length !== 2 ||
    typeof row.prompt !== 'string' ||
    !row.prompt.trim() ||
    !isPositiveInt(row.durationSec)
  )
    return
  return { prompt: row.prompt, durationSec: row.durationSec }
}

function elementRef(raw: unknown) {
  const ref = asRecord(raw)
  if (!ref || Object.keys(ref).length !== 2 || !isText(ref.assetId, 128) || !isText(ref.versionId, 128))
    return
  return { assetId: ref.assetId, versionId: ref.versionId }
}
function elementText(raw: unknown): raw is string {
  return typeof raw === 'string' && !!raw.trim()
}
function elementFields(item: Record<string, unknown>) {
  const { name, role, description } = item
  if (!elementText(name) || !elementText(role)) return
  if (description !== undefined && !elementText(description)) return
  if (Object.keys(item).some((k) => !['name', 'role', 'references', 'description'].includes(k))) return
  return { name, role, ...(description !== undefined && { description }) }
}
export function readVideoElements(raw: unknown) {
  if (!Array.isArray(raw) || !isIntegerBetween(raw.length, 1, 8)) return
  const elements = []
  for (const value of raw) {
    const item = asRecord(value)
    if (!item || !Array.isArray(item.references) || !item.references.length) return
    const fields = elementFields(item)
    if (!fields) return
    const references = []
    for (const link of item.references) {
      const ref = elementRef(link)
      if (!ref) return
      references.push(ref)
    }
    elements.push({ ...fields, references })
  }
  return elements
}
