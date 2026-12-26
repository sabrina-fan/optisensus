import { parseCameraControl } from './camera/camera-control.ts'
import { asRecord } from './identity-client.ts'
import { parseModelInvocation } from './model-settings-model.ts'
import { parseGeneration, requiredTexts, safeInt, textOf } from './image-creation-parse.ts'
import type {
  ImageCreationArtifact,
  ImageCreationDraft,
  ImageCreationError,
  ImageCreationGeneration,
  ImageCreationReference,
  ImageCreationRegistered,
  ImageCreationRequest,
  ImageCreationStoredState,
  ImageCreationTask,
  ImageCreationTaskStatus,
  ImageCreationUsage,
} from './image-creation-types.ts'

const RATIO = /^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$/u
const TASK_STATUSES: readonly ImageCreationTaskStatus[] = ['pending', 'succeeded', 'failed', 'uncertain']

function storedRegistrationMatches(
  record: Record<string, unknown>,
  artifact: ImageCreationArtifact,
  fields: Record<'assetId' | 'assetName' | 'versionId' | 'digest' | 'contentType', string>,
): boolean {
  if (record.index !== artifact.index || fields.digest !== artifact.digest) return false
  if (!fields.contentType.startsWith('image/')) return false
  return safeInt(record.byteSize, 1) === artifact.byteSize
}

function parseStoredRegistration(
  value: unknown,
  artifact: ImageCreationArtifact,
): ImageCreationRegistered | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const fields = requiredTexts(record, [
    'assetId',
    'assetName',
    'versionId',
    'digest',
    'contentType',
  ] as const)
  if (!fields || !storedRegistrationMatches(record, artifact, fields)) return undefined
  const byteSize = safeInt(record.byteSize, 1)!
  const versionNumber = safeInt(record.versionNumber, 1)
  if (!versionNumber) return undefined
  return { index: artifact.index, ...fields, byteSize, versionNumber }
}

function parseStoredRegistrations(
  value: unknown,
  artifacts: readonly ImageCreationArtifact[],
): ImageCreationRegistered[] | undefined {
  if (!Array.isArray(value) || value.length !== artifacts.length) return undefined
  const result: ImageCreationRegistered[] = []
  const assets = new Set<string>()
  for (let index = 0; index < artifacts.length; index += 1) {
    const item = parseStoredRegistration(value[index], artifacts[index]!)
    if (item === undefined || assets.has(item.assetId)) return undefined
    assets.add(item.assetId)
    result.push(item)
  }
  return result
}

function parseReference(value: unknown): ImageCreationReference | undefined {
  const record = asRecord(value)
  const fields = record
    ? requiredTexts(record, ['assetId', 'versionId', 'name', 'contentType'] as const)
    : undefined
  return fields ? { ...fields } : undefined
}

function parseReferences(value: unknown, max: number): ImageCreationReference[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined
  const references: ImageCreationReference[] = []
  for (const item of value) {
    const reference = parseReference(item)
    if (reference === undefined) return undefined
    references.push(reference)
  }
  return references
}

function parseDraft(value: unknown): ImageCreationDraft | undefined {
  const record = asRecord(value)
  if (!record || typeof record.prompt !== 'string') return undefined
  const profileKey = typeof record.profileKey === 'string' ? record.profileKey : ''
  const aspectRatio = textOf(record.aspectRatio)
  const countInput = typeof record.countInput === 'string' ? record.countInput : '1'
  const references = parseReferences(record.references, 32)
  if (!aspectRatio || !references) return undefined
  const camera = parseCameraControl(record.camera)
  return {
    ...(record.panorama === true ? { panorama: true } : {}),
    ...(camera.ok ? { camera: camera.value } : {}),
    prompt: record.prompt,
    profileKey,
    aspectRatio,
    countInput,
    references,
  }
}

function parseSplit(value: unknown) {
  const item = asRecord(value)
  if (!item) return undefined
  const id = textOf(item.id)
  const index = safeInt(item.index, 1)
  const total = safeInt(item.total, 2)
  return id && index && total && index <= total && total <= 10 ? { id, index, total } : undefined
}

export function parseSnapshot(value: unknown): ImageCreationRequest | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const fields = requiredTexts(record, ['prompt', 'profileKey', 'aspectRatio'] as const)
  const count = safeInt(record.count, 1)
  const references = parseReferences(record.references, 64)
  if (record.modelId !== undefined && !validStoredModel(record.modelId, record.configVersion))
    return undefined
  const options = parseSnapshotOptions(record)
  if (!options) return undefined
  if (!fields || !count || !RATIO.test(fields.aspectRatio) || !references) return undefined
  return {
    ...fields,
    count,
    references,
    ...options,
  }
}

function validStoredModel(id: unknown, version: unknown) {
  return typeof id === 'string' && /^[A-Za-z0-9._:/@-]{1,128}$/u.test(id) && safeInt(version, 1) !== undefined
}

function parseSnapshotOptions(record: Record<string, unknown>) {
  const split = parseSplit(record.split)
  if (record.split !== undefined && (!split || record.count !== 1 || !safeInt(record.configVersion, 1)))
    return undefined
  return {
    ...(split ? { split } : {}),
    ...(typeof record.modelId === 'string' ? { modelId: record.modelId } : {}),
    ...(typeof record.configVersion === 'number' ? { configVersion: record.configVersion } : {}),
    ...(typeof record.quality === 'string' ? { quality: record.quality } : {}),
    ...(typeof record.resolution === 'string' ? { resolution: record.resolution } : {}),
  }
}

type OptionalValue<T> = { ok: true; value: T | undefined } | { ok: false; optional: true }

function optionalValue<T>(value: unknown, parser: (raw: unknown) => T | undefined): OptionalValue<T> {
  if (value === undefined) return { ok: true, value: undefined }
  const parsed = parser(value)
  return parsed === undefined ? { ok: false, optional: true } : { ok: true, value: parsed }
}

function parseErrorRecord(value: unknown): ImageCreationError | undefined {
  const record = asRecord(value)
  const fields = record ? requiredTexts(record, ['code', 'message'] as const) : undefined
  return fields ? { ...fields } : undefined
}

const USAGE_KEYS = ['inputTokens', 'outputTokens', 'totalTokens', 'providerFeeMicros'] as const

type UsageKey = (typeof USAGE_KEYS)[number]

function isUsageKey(value: string): value is UsageKey {
  return (USAGE_KEYS as readonly string[]).includes(value)
}

function parseUsageRecord(value: unknown): ImageCreationUsage | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  if (Object.keys(record).some((key) => !isUsageKey(key))) return undefined
  const usage: ImageCreationUsage = {}
  for (const key of USAGE_KEYS) {
    if (!Object.hasOwn(record, key)) continue
    const parsed = safeInt(record[key], 0)
    if (parsed === undefined) return undefined
    usage[key] = parsed
  }
  return usage
}

type StoredTaskBase = Pick<
  ImageCreationTask,
  'id' | 'idempotencyKey' | 'createdAt' | 'updatedAt' | 'status' | 'snapshot'
>

function parseStoredTaskBase(record: Record<string, unknown>): StoredTaskBase | undefined {
  const fields = requiredTexts(record, ['id', 'idempotencyKey', 'createdAt', 'updatedAt'] as const)
  const status = TASK_STATUSES.find((item) => item === record.status)
  const snapshot = parseSnapshot(record.snapshot)
  if (!fields || !status || !snapshot) return undefined
  return { ...fields, status, snapshot }
}

type StoredTaskResult = {
  generation?: ImageCreationGeneration
  registered: ImageCreationRegistered[]
}

function parseStoredTaskResult(
  record: Record<string, unknown>,
  snapshot: ImageCreationRequest,
): StoredTaskResult | undefined {
  if (record.generation === undefined) {
    return Array.isArray(record.registered) && record.registered.length === 0 ? { registered: [] } : undefined
  }
  const generation = parseGeneration(record.generation, snapshot.count)
  if (!generation) return undefined
  const registered = parseStoredRegistrations(record.registered, generation.artifacts)
  return registered ? { generation, registered } : undefined
}

type StoredTaskMeta = Pick<ImageCreationTask, 'invocationId' | 'invocation' | 'error' | 'usage' | 'replayed'>

function parseStoredTaskMeta(record: Record<string, unknown>): StoredTaskMeta | undefined {
  const invocation = optionalValue(record.invocation, parseModelInvocation)
  const error = optionalValue(record.error, parseErrorRecord)
  const usage = optionalValue(record.usage, parseUsageRecord)
  if (!invocation.ok || !error.ok || !usage.ok) return undefined
  return {
    ...(typeof record.invocationId === 'string' ? { invocationId: record.invocationId } : {}),
    ...(invocation.value === undefined ? {} : { invocation: invocation.value }),
    ...(error.value === undefined ? {} : { error: error.value }),
    ...(usage.value === undefined ? {} : { usage: usage.value }),
    ...(typeof record.replayed === 'boolean' ? { replayed: record.replayed } : {}),
  }
}

function parseStoredTask(value: unknown): ImageCreationTask | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const base = parseStoredTaskBase(record)
  if (!base) return undefined
  const result = parseStoredTaskResult(record, base.snapshot)
  if (!result) return undefined
  if (
    base.status === 'succeeded' &&
    (!result.generation || result.registered.length !== base.snapshot.count)
  ) {
    return undefined
  }
  const meta = parseStoredTaskMeta(record)
  if (!meta) return undefined
  return { ...base, ...meta, ...result }
}

export function parseImageCreationStoredState(raw: string | null): ImageCreationStoredState | undefined {
  if (!raw) return undefined
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }
  const record = asRecord(value)
  if (!record || record.version !== 1) return undefined
  const draft = parseDraft(record.draft)
  if (!draft || !Array.isArray(record.tasks) || record.tasks.length > 50) return undefined
  const tasks: ImageCreationTask[] = []
  for (const item of record.tasks) {
    const task = parseStoredTask(item)
    if (task === undefined) return undefined
    tasks.push(task)
  }
  return { version: 1, draft, tasks }
}
