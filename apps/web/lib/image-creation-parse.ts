import { asRecord } from './identity-client.ts'
import { parseModelInvocation } from './model-settings-model.ts'
import type { ModelInvocation } from './model-settings-types.ts'
import type {
  ImageCreationArtifact,
  ImageCreationAsset,
  ImageCreationError,
  ImageCreationGeneration,
  ImageCreationProjectOption,
  ImageCreationRegistered,
} from './image-creation-types.ts'

const DIGEST = /^[0-9a-f]{64}$/u
const IMAGE_MEDIA = /^image\/[a-z0-9][a-z0-9.+-]{0,63}$/u
const EMPTY_STATUSES: readonly string[] = [
  'pending',
  'running',
  'failed',
  'cancelled',
  'interrupted',
  'unknown',
]

export function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function safeInt(value: unknown, min: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : undefined
}

export function requiredTexts<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const key of keys) {
    const value = textOf(record[key])
    if (value === undefined) return undefined
    result[key] = value
  }
  return result
}

function parseArtifactIdentity(
  record: Record<string, unknown>,
  expectedIndex: number,
): Pick<ImageCreationArtifact, 'index' | 'platformVersionId' | 'digest' | 'mediaType'> | undefined {
  if (Object.hasOwn(record, 'durationMs')) return undefined
  const index = safeInt(record.index, 0)
  const fields = requiredTexts(record, ['platformVersionId', 'digest', 'mediaType'] as const)
  if (index !== expectedIndex || !fields || !DIGEST.test(fields.digest)) return undefined
  if (!IMAGE_MEDIA.test(fields.mediaType)) return undefined
  return { index, ...fields }
}

function parseArtifactNumbers(
  record: Record<string, unknown>,
): Pick<ImageCreationArtifact, 'byteSize' | 'width' | 'height'> | undefined {
  const byteSize = safeInt(record.byteSize, 1)
  const width = safeInt(record.width, 1)
  const height = safeInt(record.height, 1)
  if (byteSize === undefined || width === undefined || height === undefined) return undefined
  return { byteSize, width, height }
}

function parseArtifact(value: unknown, expectedIndex: number): ImageCreationArtifact | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const identity = parseArtifactIdentity(record, expectedIndex)
  const numbers = parseArtifactNumbers(record)
  if (!identity || !numbers) return undefined
  return { ...identity, ...numbers }
}

export function parseImageArtifacts(
  value: unknown,
  expectedCount: number,
): ImageCreationArtifact[] | undefined {
  if (!Array.isArray(value) || value.length !== expectedCount) return undefined
  const artifacts: ImageCreationArtifact[] = []
  const versions = new Set<string>()
  for (let index = 0; index < value.length; index += 1) {
    const artifact = parseArtifact(value[index], index)
    if (artifact === undefined || versions.has(artifact.platformVersionId)) return undefined
    versions.add(artifact.platformVersionId)
    artifacts.push(artifact)
  }
  return artifacts
}

function parseVersion(value: unknown, artifact: ImageCreationArtifact) {
  const record = asRecord(value)
  const fields = record ? requiredTexts(record, ['versionId', 'sha256', 'contentType'] as const) : undefined
  const byteSize = record ? safeInt(record.byteSize, 1) : undefined
  const versionNumber = record ? safeInt(record.versionNumber, 1) : undefined
  if (!fields || !byteSize || !versionNumber || !fields.contentType.startsWith('image/')) return undefined
  if (fields.sha256 !== artifact.digest || byteSize !== artifact.byteSize) return undefined
  return {
    versionId: fields.versionId,
    digest: fields.sha256,
    contentType: fields.contentType,
    byteSize,
    versionNumber,
  }
}

function parseRegistration(
  value: unknown,
  artifact: ImageCreationArtifact,
): ImageCreationRegistered | undefined {
  const record = asRecord(value)
  if (!record || record.index !== artifact.index) return undefined
  const fields = requiredTexts(record, ['assetId', 'assetName'] as const)
  const version = parseVersion(record.version, artifact)
  if (!fields || !version) return undefined
  return { index: artifact.index, ...fields, ...version }
}

export function parseImageRegistrations(
  value: unknown,
  artifacts: readonly ImageCreationArtifact[],
): ImageCreationRegistered[] | undefined {
  if (!Array.isArray(value) || value.length !== artifacts.length) return undefined
  const registered: ImageCreationRegistered[] = []
  const assets = new Set<string>()
  for (let index = 0; index < artifacts.length; index += 1) {
    const registration = parseRegistration(value[index], artifacts[index]!)
    if (registration === undefined || assets.has(registration.assetId)) return undefined
    assets.add(registration.assetId)
    registered.push(registration)
  }
  return registered
}

export function parseGeneration(value: unknown, expectedCount: number): ImageCreationGeneration | undefined {
  const record = asRecord(value)
  if (!record || record.kind !== 'image') return undefined
  const artifacts = parseImageArtifacts(record.artifacts, expectedCount)
  if (artifacts === undefined) return undefined
  return { kind: 'image', artifacts }
}

export type ParsedImageEnvelope = {
  replayed: boolean
  invocation: ModelInvocation
  generation: ImageCreationGeneration | null
  registered: ImageCreationRegistered[]
}

function parseReplayFlag(
  payload: Record<string, unknown>,
  mode: 'generate' | 'collect',
): boolean | undefined {
  if (mode === 'generate') return typeof payload.replayed === 'boolean' ? payload.replayed : undefined
  return payload.replayed === undefined ? false : undefined
}

function parseEnvelopeHead(
  payload: Record<string, unknown>,
  mode: 'generate' | 'collect',
): { replayed: boolean; invocation: ModelInvocation } | undefined {
  if (payload.status !== 'ok') return undefined
  const replayed = parseReplayFlag(payload, mode)
  const invocation = parseModelInvocation(payload.invocation)
  if (replayed === undefined || !invocation) return undefined
  return { replayed, invocation }
}

function parseSucceededEnvelope(
  generationValue: unknown,
  registeredValue: unknown,
  expectedCount: number,
): { generation: ImageCreationGeneration; registered: ImageCreationRegistered[] } | undefined {
  const generation = parseGeneration(generationValue, expectedCount)
  if (generation === undefined) return undefined
  const registered = parseImageRegistrations(registeredValue, generation.artifacts)
  return registered === undefined ? undefined : { generation, registered }
}

function parseEnvelopeContent(
  payload: Record<string, unknown>,
  invocation: ModelInvocation,
  expectedCount: number,
): { generation: ImageCreationGeneration | null; registered: ImageCreationRegistered[] } | undefined {
  if (invocation.status === 'succeeded') {
    return parseSucceededEnvelope(payload.generation, payload.registered, expectedCount)
  }
  if (!EMPTY_STATUSES.includes(invocation.status)) return undefined
  const emptyRegistered = Array.isArray(payload.registered) && payload.registered.length === 0
  if (payload.generation !== null || !emptyRegistered) return undefined
  return { generation: null, registered: [] }
}

export function parseImageGenerationEnvelope(
  payload: Record<string, unknown>,
  expectedCount: number,
  mode: 'generate' | 'collect' = 'generate',
): ParsedImageEnvelope | undefined {
  const head = parseEnvelopeHead(payload, mode)
  if (!head) return undefined
  const content = parseEnvelopeContent(payload, head.invocation, expectedCount)
  if (!content) return undefined
  return { ...head, ...content }
}

export function parseImageError(
  payload: Record<string, unknown> | undefined,
  fallbackCode: string,
  fallbackMessage: string,
): ImageCreationError {
  return {
    code: textOf(payload?.code) ?? fallbackCode,
    message: textOf(payload?.message) ?? fallbackMessage,
  }
}

function parseProjectOption(value: unknown): ImageCreationProjectOption | undefined {
  const record = asRecord(value)
  if (!record || typeof record.canWrite !== 'boolean') return undefined
  const fields = requiredTexts(record, ['id', 'name', 'updatedAt'] as const)
  if (!fields) return undefined
  return { ...fields, canWrite: record.canWrite }
}

export function parseImageProjectsEnvelope(
  payload: Record<string, unknown>,
): ImageCreationProjectOption[] | undefined {
  if (payload.status !== 'ok' || !Array.isArray(payload.projects)) return undefined
  const projects: ImageCreationProjectOption[] = []
  for (const item of payload.projects) {
    const project = parseProjectOption(item)
    if (project === undefined) return undefined
    projects.push(project)
  }
  return projects
}

function parseAssetVersion(
  value: unknown,
): Pick<ImageCreationAsset, 'versionId' | 'contentType' | 'byteSize' | 'digest'> | undefined {
  const record = asRecord(value)
  const fields = record ? requiredTexts(record, ['versionId', 'contentType', 'sha256'] as const) : undefined
  const byteSize = record ? safeInt(record.byteSize, 1) : undefined
  if (!fields || !byteSize || !fields.contentType.startsWith('image/')) return undefined
  return { versionId: fields.versionId, contentType: fields.contentType, byteSize, digest: fields.sha256 }
}

function parseAsset(value: unknown): ImageCreationAsset | null | undefined {
  const record = asRecord(value)
  const base = record ? requiredTexts(record, ['id', 'status', 'category'] as const) : undefined
  if (!record || !base) return undefined
  if (base.status !== 'active' || base.category !== 'image') return null
  const name = textOf(record.name)
  const version = parseAssetVersion(record.currentVersion)
  if (!name || !version) return undefined
  return { id: base.id, name, ...version }
}

export function parseImageAssetsEnvelope(payload: Record<string, unknown>): ImageCreationAsset[] | undefined {
  if (payload.status !== 'ok' || !Array.isArray(payload.assets)) return undefined
  const assets: ImageCreationAsset[] = []
  for (const item of payload.assets) {
    const asset = parseAsset(item)
    if (asset === undefined) return undefined
    if (asset !== null) assets.push(asset)
  }
  return assets
}
