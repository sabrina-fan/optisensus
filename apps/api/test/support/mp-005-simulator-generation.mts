import { invalidRequest, isRecord, validBoundedInt } from './mp-005-simulator-shared.mts'
import { sha256 } from './mp-005-simulator-params.mts'
import {
  SimHttpError,
  type SimGenerationConfig,
  type SimGenerationKind,
  type SimGenerationRole,
  type SimModeOutcome,
  type SimProfileConfig,
  type SimUsage,
} from './mp-005-simulator-types.mts'

const KIND_LIST: readonly SimGenerationKind[] = ['image', 'video', 'workflow']
const ROLE_LIST: readonly SimGenerationRole[] = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
  'mask',
]
const RATIO = /^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$/u
const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const DIGEST = /^[0-9a-f]{64}$/u
const MEDIA = /^(audio|image|video)\/[a-z0-9][a-z0-9.+-]{0,63}$/u
const SINGLETONS: readonly SimGenerationRole[] = ['first_frame', 'last_frame', 'mask']

export const GENERATION_USAGE: SimUsage = {
  inputTokens: 50,
  outputTokens: 20,
  totalTokens: 70,
  providerFeeMicros: 80,
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = new Set([...required, ...optional])
  return (
    Object.keys(value).every((key) => allowed.has(key)) && required.every((key) => Object.hasOwn(value, key))
  )
}

function parseUniqueStrings(
  value: unknown,
  max: number,
  parse: (item: unknown) => string | undefined,
  min = 0,
): string[] | undefined {
  if (!Array.isArray(value) || value.length < min || value.length > max) return undefined
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined || seen.has(parsed)) return undefined
    seen.add(parsed)
    result.push(parsed)
  }
  return result
}

function parseKind(value: unknown): SimGenerationKind | undefined {
  return (KIND_LIST as readonly unknown[]).includes(value) ? (value as SimGenerationKind) : undefined
}

function parseRole(value: unknown): SimGenerationRole | undefined {
  return (ROLE_LIST as readonly unknown[]).includes(value) ? (value as SimGenerationRole) : undefined
}

function parseRatio(value: unknown): string | undefined {
  return typeof value === 'string' && RATIO.test(value) ? value : undefined
}

function parseKey(value: unknown): string | undefined {
  return typeof value === 'string' && KEY.test(value) ? value : undefined
}

function parseWorkflows(value: unknown): { key: string; versions: string[] }[] | undefined {
  if (!Array.isArray(value) || value.length > 16) return undefined
  const seen = new Set<string>()
  const workflows: { key: string; versions: string[] }[] = []
  for (const item of value) {
    if (!isRecord(item) || !exactKeys(item, ['key', 'versions'])) return undefined
    const key = parseKey(item.key)
    const versions = parseUniqueStrings(item.versions, 16, parseKey, 1)
    if (key === undefined || versions === undefined || seen.has(key)) return undefined
    seen.add(key)
    workflows.push({ key, versions })
  }
  return workflows
}

const GENERATION_CONFIG_KEYS = [
  'kinds',
  'aspectRatios',
  'maxCount',
  'referenceRoles',
  'maxReferences',
  'workflows',
] as const

function validGenerationConfigKeys(value: Record<string, unknown>): boolean {
  if (!Object.hasOwn(value, 'kinds')) return false
  return Object.keys(value).every((key) => (GENERATION_CONFIG_KEYS as readonly string[]).includes(key))
}

function parseOptionalList(
  value: unknown,
  max: number,
  parse: (item: unknown) => string | undefined,
): string[] | undefined {
  return value === undefined ? [] : parseUniqueStrings(value, max, parse)
}

function parseGenerationParts(value: Record<string, unknown>) {
  return {
    kinds: parseUniqueStrings(value.kinds, 3, parseKind, 1),
    aspectRatios: parseOptionalList(value.aspectRatios, 16, parseRatio),
    maxCount: value.maxCount === undefined ? 1 : value.maxCount,
    referenceRoles: parseOptionalList(value.referenceRoles, 6, parseRole),
    maxReferences: value.maxReferences === undefined ? 0 : value.maxReferences,
    workflows: value.workflows === undefined ? [] : parseWorkflows(value.workflows),
  }
}

function validGenerationConfigParts(parts: ReturnType<typeof parseGenerationParts>): boolean {
  const listsValid =
    parts.kinds !== undefined &&
    parts.aspectRatios !== undefined &&
    parts.referenceRoles !== undefined &&
    parts.workflows !== undefined
  if (!listsValid) return false
  return validBoundedInt(parts.maxCount, 1, 10) && validBoundedInt(parts.maxReferences, 0, 8)
}

export function parseGenerationConfigInput(value: unknown): SimGenerationConfig | undefined {
  if (!isRecord(value) || !validGenerationConfigKeys(value)) return undefined
  const parts = parseGenerationParts(value)
  if (!validGenerationConfigParts(parts)) return undefined
  return {
    kinds: parts.kinds as SimGenerationKind[],
    aspectRatios: parts.aspectRatios as string[],
    maxCount: parts.maxCount as number,
    referenceRoles: parts.referenceRoles as SimGenerationRole[],
    maxReferences: parts.maxReferences as number,
    workflows: parts.workflows as { key: string; versions: string[] }[],
  }
}

function validateGenerationSample(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['assetVersionId', 'digest', 'mediaType'])) invalidRequest()
  if (parseKey(value.assetVersionId) === undefined) invalidRequest()
  if (typeof value.digest !== 'string' || !DIGEST.test(value.digest)) invalidRequest()
  if (typeof value.mediaType !== 'string' || !MEDIA.test(value.mediaType)) invalidRequest()
}

function validateGenerationReference(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['role', 'sample'])) invalidRequest()
  if (parseRole(value.role) === undefined) invalidRequest()
  validateGenerationSample(value.sample)
}

function validateGenerationWorkflow(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['key', 'version'])) invalidRequest()
  if (parseKey(value.key) === undefined || parseKey(value.version) === undefined) invalidRequest()
}

function validateGenerationReferencesShape(value: unknown): void {
  if (!Array.isArray(value) || value.length > 8) invalidRequest()
  for (const reference of value) validateGenerationReference(reference)
}

function validateGenerationOptions(value: Record<string, unknown>): void {
  if (value.references !== undefined) validateGenerationReferencesShape(value.references)
  if (value.aspectRatio !== undefined && parseRatio(value.aspectRatio) === undefined) invalidRequest()
  if (value.count !== undefined && !validBoundedInt(value.count, 1, 10)) invalidRequest()
  if (value.workflow !== undefined) validateGenerationWorkflow(value.workflow)
}

export function validateGenerationShape(value: unknown): void {
  if (!isRecord(value) || !exactKeys(value, ['kind'], ['references', 'aspectRatio', 'count', 'workflow'])) {
    invalidRequest()
  }
  if (parseKind(value.kind) === undefined) invalidRequest()
  validateGenerationOptions(value)
}

function combinationUnsupported(): never {
  throw new SimHttpError(422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED')
}

function mediaAllowed(role: SimGenerationRole, kind: SimGenerationKind, mediaType: string): boolean {
  if (role === 'reference') {
    return kind === 'image'
      ? mediaType.startsWith('image/')
      : mediaType.startsWith('image/') || mediaType.startsWith('video/') || mediaType.startsWith('audio/')
  }
  if (role === 'video_reference') return mediaType.startsWith('video/')
  if (role === 'audio_reference') return mediaType.startsWith('audio/')
  return mediaType.startsWith('image/')
}

function validateReferences(
  config: SimGenerationConfig,
  kind: SimGenerationKind,
  references: readonly Record<string, unknown>[],
): void {
  if (references.length > config.maxReferences) combinationUnsupported()
  const singletons = new Set<string>()
  for (const reference of references) {
    const role = reference.role as SimGenerationRole
    const sample = reference.sample as Record<string, unknown>
    if (!config.referenceRoles.includes(role)) combinationUnsupported()
    if (kind === 'image' && role !== 'reference' && role !== 'mask') combinationUnsupported()
    if (!mediaAllowed(role, kind, sample.mediaType as string)) combinationUnsupported()
    if (SINGLETONS.includes(role)) {
      if (singletons.has(role)) combinationUnsupported()
      singletons.add(role)
    }
  }
}

function validateWorkflow(config: SimGenerationConfig, input: Record<string, unknown>): void {
  const workflow = input.workflow
  if (input.kind !== 'workflow') {
    if (workflow !== undefined) combinationUnsupported()
    return
  }
  if (workflow === undefined) combinationUnsupported()
  const parsed = workflow as Record<string, unknown>
  const allowed = config.workflows.find((item) => item.key === parsed.key)
  if (allowed === undefined || !allowed.versions.includes(parsed.version as string)) combinationUnsupported()
}

function validateGenerationCombination(config: SimGenerationConfig, input: Record<string, unknown>): void {
  if (!config.kinds.includes(input.kind as SimGenerationKind)) combinationUnsupported()
  const count = typeof input.count === 'number' ? input.count : 1
  if (!validBoundedInt(count, 1, config.maxCount)) combinationUnsupported()
  if (input.aspectRatio !== undefined && !config.aspectRatios.includes(input.aspectRatio as string)) {
    combinationUnsupported()
  }
  const references = Array.isArray(input.references) ? input.references.filter(isRecord) : []
  validateReferences(config, input.kind as SimGenerationKind, references)
  validateWorkflow(config, input)
}

export function validateGenerationRequest(
  config: SimGenerationConfig | undefined,
  provider: SimProfileConfig['provider'],
  input: Record<string, unknown>,
): void {
  const generation = input.generation
  if (!isRecord(generation)) return
  if (config === undefined || !config.kinds.includes(generation.kind as SimGenerationKind)) {
    combinationUnsupported()
  }
  if (provider === 'bailian') throw new SimHttpError(422, 'MODEL_GENERATION_UNSUPPORTED')
  validateGenerationCombination(config, generation)
}

function dimensions(aspectRatio: unknown): { width: number; height: number } {
  if (typeof aspectRatio !== 'string') return { width: 1024, height: 1024 }
  const [rawWidth, rawHeight] = aspectRatio.split(':')
  const width = Number(rawWidth)
  const height = Number(rawHeight)
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    return { width: 1024, height: 1024 }
  }
  const scale = 1024 / Math.max(width, height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function failedOutcome(): SimModeOutcome {
  return {
    status: 'failed',
    output: null,
    error: { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false },
    usage: GENERATION_USAGE,
    stream: null,
  }
}

type Artifact = Record<string, unknown>

function baseArtifacts(
  generation: Record<string, unknown>,
  modelId: string,
  parameters: Record<string, unknown>,
): Artifact[] {
  const kind = generation.kind as SimGenerationKind
  const count = typeof generation.count === 'number' ? generation.count : 1
  const size = dimensions(generation.aspectRatio)
  const workflowVideo = kind === 'workflow' && modelId.includes('workflow-video')
  const mediaType = kind === 'video' || workflowVideo ? 'video/mp4' : 'image/png'
  return Array.from({ length: count }, (_, index) => {
    const digest = sha256({ modelId, generation, parameters, index })
    return {
      index,
      platformVersionId: `av_sim_${digest.slice(0, 24)}`,
      digest,
      mediaType,
      byteSize: 5000 + index * 11,
      width: size.width,
      height: size.height,
      ...(mediaType === 'video/mp4' ? { durationMs: 5000 } : {}),
    }
  })
}

function mutateAll(
  artifacts: Artifact[],
  modelId: string,
  marker: string,
  apply: (artifact: Artifact) => void,
): void {
  if (!modelId.includes(marker)) return
  for (const artifact of artifacts) apply(artifact)
}

function mutateDuration(artifacts: Artifact[], modelId: string): void {
  if (!modelId.includes('generation-duration')) return
  for (const artifact of artifacts) {
    if (artifact.mediaType === 'video/mp4') delete artifact.durationMs
    else artifact.durationMs = 1000
  }
}

function mutateGap(artifacts: Artifact[], modelId: string): void {
  if (!modelId.includes('generation-gap')) return
  artifacts.forEach((artifact, index) => {
    artifact.index = index + 1
  })
}

function mutateDuplicate(artifacts: Artifact[], modelId: string): void {
  if (!modelId.includes('generation-dupe-version')) return
  const first = artifacts[0]
  const second = artifacts[1]
  if (first && second) second.platformVersionId = first.platformVersionId
}

function mutateArtifacts(artifacts: Artifact[], modelId: string): Artifact[] {
  if (modelId.includes('generation-short')) return artifacts.slice(0, -1)
  mutateDuplicate(artifacts, modelId)
  mutateAll(artifacts, modelId, 'generation-bad-type', (artifact) => {
    artifact.mediaType = 'text/plain'
  })
  mutateAll(artifacts, modelId, 'generation-bad-version', (artifact) => {
    artifact.platformVersionId = 'bad version'
  })
  mutateAll(artifacts, modelId, 'generation-bad-digest', (artifact) => {
    artifact.digest = 'A'.repeat(64)
  })
  mutateDuration(artifacts, modelId)
  mutateGap(artifacts, modelId)
  return artifacts
}

export function generationOutcome(
  input: Record<string, unknown>,
  modelId: string,
  parameters: Record<string, unknown> = {},
): SimModeOutcome {
  if (!isRecord(input.generation)) return failedOutcome()
  if (modelId.includes('generation-text')) return failedOutcome()
  const generation = input.generation
  const artifacts = mutateArtifacts(baseArtifacts(generation, modelId, parameters), modelId)
  return {
    status: 'succeeded',
    output: { kind: generation.kind, artifacts },
    error: null,
    usage: GENERATION_USAGE,
    stream: null,
  }
}
