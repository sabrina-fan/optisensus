import { createHash } from 'node:crypto'
import { isRecord, validBoundedInt } from './mp-005-simulator-shared.mts'
import { sha256 } from './mp-005-simulator-params.mts'
import { seedancePixelSize, validateSeedanceGeneration } from './mp-005-simulator-seedance.mts'
import {
  SimHttpError,
  type SimGenerationConfig,
  type SimGenerationKind,
  type SimGenerationRole,
  type SimModeOutcome,
  type SimProfileConfig,
  type SimUsage,
} from './mp-005-simulator-types.mts'

import { validateGenerationShape as ordinaryShape } from './mp-005-simulator-generation-config.mts'
export { parseGenerationConfigInput } from './mp-005-simulator-generation-config.mts'
export function validateGenerationShape(value: unknown) {
  if (!isRecord(value)) return ordinaryShape(value)
  const { sourceDraft, shots, elements, ...base } = value
  if ([sourceDraft, shots, elements].filter((v) => v !== undefined).length > 1) combinationUnsupported()
  ordinaryShape(base)
}

const SINGLETONS: readonly SimGenerationRole[] = ['first_frame', 'last_frame', 'mask']

const GENERATION_USAGE: SimUsage = {
  inputTokens: 50,
  outputTokens: 20,
  totalTokens: 70,
  providerFeeMicros: 80,
  providerFeeCny: { currency: 'CNY', amount: '0.000080' },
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

function validateReferenceAuthorization(reference: Record<string, unknown>): void {
  if (reference.realPerson === true && reference.assetUri === undefined) {
    throw new SimHttpError(422, 'MODEL_GENERATION_AUTHORIZATION_REQUIRED')
  }
}

function validateReferenceRole(
  config: SimGenerationConfig,
  kind: SimGenerationKind,
  role: SimGenerationRole,
): void {
  if (!config.referenceRoles.includes(role)) combinationUnsupported()
  if (kind === 'image' && role !== 'reference' && role !== 'mask') combinationUnsupported()
}

function validateReferenceMedia(role: SimGenerationRole, kind: SimGenerationKind, mediaType: string): void {
  if (!mediaAllowed(role, kind, mediaType)) combinationUnsupported()
}

function validateReferenceSingleton(role: SimGenerationRole, singletons: Set<string>): void {
  if (!SINGLETONS.includes(role)) return
  if (singletons.has(role)) combinationUnsupported()
  singletons.add(role)
}

function validateReference(
  config: SimGenerationConfig,
  kind: SimGenerationKind,
  reference: Record<string, unknown>,
  singletons: Set<string>,
): void {
  const role = reference.role as SimGenerationRole
  const sample = reference.sample as Record<string, unknown>
  validateReferenceAuthorization(reference)
  validateReferenceRole(config, kind, role)
  validateReferenceMedia(role, kind, sample.mediaType as string)
  validateReferenceSingleton(role, singletons)
}

function validateReferences(
  config: SimGenerationConfig,
  kind: SimGenerationKind,
  references: readonly Record<string, unknown>[],
): void {
  if (references.length > config.maxReferences) combinationUnsupported()
  const singletons = new Set<string>()
  for (const reference of references) validateReference(config, kind, reference, singletons)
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

function validateResolution(config: SimGenerationConfig, input: Record<string, unknown>): void {
  if (config.resolutions.length === 0) {
    if (input.resolution !== undefined) combinationUnsupported()
    return
  }
  if (typeof input.resolution !== 'string' || !config.resolutions.includes(input.resolution)) {
    combinationUnsupported()
  }
}

function validateGenerationCombination(config: SimGenerationConfig, input: Record<string, unknown>): void {
  if (!config.kinds.includes(input.kind as SimGenerationKind)) combinationUnsupported()
  const count = typeof input.count === 'number' ? input.count : 1
  if (!validBoundedInt(count, 1, config.maxCount)) combinationUnsupported()
  if (input.aspectRatio !== undefined && !config.aspectRatios.includes(input.aspectRatio as string)) {
    combinationUnsupported()
  }
  validateResolution(config, input)
  const references = Array.isArray(input.references) ? input.references.filter(isRecord) : []
  validateReferences(config, input.kind as SimGenerationKind, references)
  validateWorkflow(config, input)
}

function generationUnsupported(): never {
  throw new SimHttpError(422, 'MODEL_GENERATION_UNSUPPORTED')
}

export function validateGenerationRequest(
  config: SimGenerationConfig | undefined,
  provider: SimProfileConfig['provider'],
  input: Record<string, unknown>,
  parameters: Record<string, unknown>,
): void {
  const generation = input.generation
  if (!isRecord(generation)) return
  if (config === undefined || !config.kinds.includes(generation.kind as SimGenerationKind)) {
    combinationUnsupported()
  }
  if (provider === 'bailian') generationUnsupported()
  validateGenerationCombination(config, generation)
  if (provider !== 'seedance') return
  // The gateway checks the provider adapter here. Profile labels can differ from its video support.
  if (generation.kind !== 'video') generationUnsupported()
  validateSeedanceGeneration(generation, parameters)
}

function dimensions(
  aspectRatio: unknown,
  resolution: unknown,
  modelId: string,
): { width: number; height: number } {
  if (modelId.includes('seedance')) {
    const size = seedancePixelSize({ resolution, aspectRatio })
    if (size !== undefined) return size
  }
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

export const JM_GENERATED_AUDIO_SECONDS = 2.4
const JM_GENERATED_SAMPLE_RATE = 16000

function jmWav(platformVersionId: string, seconds: number, rate = JM_GENERATED_SAMPLE_RATE): Buffer {
  const digest = Buffer.from(sha256(`jm-frequency:${platformVersionId}`), 'hex')
  const frequency = 180 + (digest.readUInt16BE() % 260)
  const samples = Math.round(rate * seconds)
  const data = Buffer.alloc(samples * 2)
  for (let index = 0; index < samples; index += 1) {
    const envelope = 0.8 + 0.2 * Math.sin((2 * Math.PI * 2.5 * index) / rate)
    const sample = Math.sin((2 * Math.PI * frequency * index) / rate) * 0.35 * envelope
    data.writeInt16LE(Math.round(sample * 32767), index * 2)
  }
  // 同音高的换片也要能区分。将版本摘要写入前 256 个 PCM 样本的最低位。
  for (const [index, byte] of digest.entries()) {
    for (let bit = 0; bit < 8; bit += 1) {
      const offset = (index * 8 + bit) * 2
      data[offset] = (data.readUInt8(offset) & 0xfe) | ((byte >> bit) & 1)
    }
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

/** Deterministic synthetic WAV bytes for a `jm-generated` simulator artifact; matching digest/byteSize. */
export function jmGeneratedBytes(platformVersionId: string): Buffer {
  return jmWav(platformVersionId, JM_GENERATED_AUDIO_SECONDS)
}

function jmGeneratedArtifact(
  index: number,
  platformVersionId: string,
  mediaType: string,
  width: number,
  height: number,
): Artifact {
  const bytes = jmGeneratedBytes(platformVersionId)
  return {
    index,
    platformVersionId,
    digest: createHash('sha256').update(bytes).digest('hex'),
    mediaType,
    byteSize: bytes.length,
    width,
    height,
    ...(mediaType === 'video/mp4' ? { durationMs: JM_GENERATED_AUDIO_SECONDS * 1000 } : {}),
  }
}

function baseArtifacts(
  generation: Record<string, unknown>,
  modelId: string,
  parameters: Record<string, unknown>,
): Artifact[] {
  const kind = generation.kind as SimGenerationKind
  const count = typeof generation.count === 'number' ? generation.count : 1
  const size = dimensions(generation.aspectRatio, generation.resolution, modelId)
  const workflowVideo = kind === 'workflow' && modelId.includes('workflow-video')
  const mediaType = kind === 'video' || workflowVideo ? 'video/mp4' : 'image/png'
  const durationSec = typeof parameters.durationSec === 'number' ? parameters.durationSec : 5
  return Array.from({ length: count }, (_, index) => {
    const digest = sha256({ modelId, generation, parameters, index })
    const platformVersionId = `av_sim_${digest.slice(0, 24)}`
    if (modelId.includes('jm-generated')) {
      return jmGeneratedArtifact(index, platformVersionId, mediaType, size.width, size.height)
    }
    return {
      index,
      platformVersionId,
      digest,
      mediaType,
      byteSize: 5000 + index * 11,
      width: size.width,
      height: size.height,
      ...(mediaType === 'video/mp4' ? { durationMs: durationSec * 1000 } : {}),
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
