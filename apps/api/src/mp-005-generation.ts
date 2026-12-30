import { AccessError } from './access-policy.js'
import {
  parsePromotion,
  type DraftPromotion,
  type VideoInput,
  type VideoElement,
} from './mp-005-video-controls.ts'
import type { AssetStore } from './asset-store.js'
import {
  MP005_GENERATION_LIMITS,
  MP005_MEDIA_TYPE,
  MP005_PATTERNS,
  isRecord,
  type ModelGenerationKind,
  type ModelGenerationReferenceRole,
  type ModelGenerationSubmission,
  type ModelGenerationWorkflowInput,
} from './mp-005-contract.js'
import { resolveAuthorizedSample, type AuthorizedSample, type SampleScope } from './mp-005-sample.js'

export type ModelGenerationArtifact = {
  readonly index: number
  readonly platformVersionId: string
  readonly digest: string
  readonly mediaType: string
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly durationMs?: number
}

export type ModelGenerationOutput = {
  readonly draftPromotion?: DraftPromotion
  readonly kind: ModelGenerationKind
  readonly artifacts: readonly ModelGenerationArtifact[]
}

type PlatformGenerationReference = {
  readonly role: ModelGenerationReferenceRole
  readonly sample: AuthorizedSample
  readonly realPerson?: boolean
  readonly assetUri?: string
}

export type ModelGenerationPlatformInput = {
  readonly generation: Omit<VideoInput, 'elements'> & {
    readonly elements?: (Omit<VideoElement, 'references'> & { references: { sample: AuthorizedSample }[] })[]
    readonly kind: ModelGenerationKind
    readonly references: readonly PlatformGenerationReference[]
    readonly aspectRatio?: string
    readonly resolution?: string
    readonly count?: number
    readonly workflow?: ModelGenerationWorkflowInput
  }
}

export async function resolveGenerationInput(
  store: AssetStore,
  scope: SampleScope,
  submission: ModelGenerationSubmission,
): Promise<ModelGenerationPlatformInput> {
  const references = await resolveReferences(store, scope, submission)
  return {
    generation: {
      kind: submission.kind,
      ...(submission.elements && { elements: await resolveElements(store, scope, submission.elements) }),
      ...(submission.shots && { shots: submission.shots }),
      ...(submission.sourceDraft && { sourceDraft: submission.sourceDraft }),
      references,
      ...(submission.aspectRatio === undefined ? {} : { aspectRatio: submission.aspectRatio }),
      ...(submission.resolution === undefined ? {} : { resolution: submission.resolution }),
      ...(submission.count === undefined ? {} : { count: submission.count }),
      ...(submission.workflow === undefined ? {} : { workflow: submission.workflow }),
    },
  }
}

export function effectiveGenerationCount(submission: ModelGenerationSubmission): number {
  return submission.count ?? 1
}

function mediaAllowedForKind(kind: ModelGenerationKind, mediaType: string): boolean {
  if (kind === 'image') return mediaType.startsWith('image/')
  if (kind === 'video') return mediaType.startsWith('video/')
  return mediaType.startsWith('image/') || mediaType.startsWith('video/')
}

function validInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function parseDuration(kind: ModelGenerationKind, value: unknown): { ok: boolean; durationMs?: number } {
  if (kind === 'image') return value === undefined ? { ok: true } : { ok: false }
  if (value === undefined) return kind === 'video' ? { ok: false } : { ok: true }
  if (!validInteger(value, 1, MP005_GENERATION_LIMITS.maxDurationMs)) return { ok: false }
  return { ok: true, durationMs: value }
}

const ARTIFACT_KEYS = new Set([
  'index',
  'platformVersionId',
  'digest',
  'mediaType',
  'byteSize',
  'width',
  'height',
  'durationMs',
])

function validPatternString(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function validArtifactIdentity(value: Record<string, unknown>, index: number): boolean {
  if (value.index !== index) return false
  if (!validPatternString(value.platformVersionId, MP005_PATTERNS.profileKey)) return false
  if (!validPatternString(value.digest, MP005_PATTERNS.digest)) return false
  return validPatternString(value.mediaType, MP005_MEDIA_TYPE)
}

function validArtifactNumbers(value: Record<string, unknown>): boolean {
  if (!validInteger(value.byteSize, 1, MP005_GENERATION_LIMITS.maxArtifactBytes)) return false
  if (!validInteger(value.width, 1, MP005_GENERATION_LIMITS.maxDimension)) return false
  return validInteger(value.height, 1, MP005_GENERATION_LIMITS.maxDimension)
}

function parseArtifact(
  value: unknown,
  index: number,
  kind: ModelGenerationKind,
): ModelGenerationArtifact | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => !ARTIFACT_KEYS.has(key))) return undefined
  if (!validArtifactIdentity(value, index)) return undefined
  if (!mediaAllowedForKind(kind, value.mediaType as string)) return undefined
  if (!validArtifactNumbers(value)) return undefined
  const duration = parseDuration(kind, value.durationMs)
  if (!duration.ok) return undefined
  return {
    index,
    platformVersionId: value.platformVersionId as string,
    digest: value.digest as string,
    mediaType: value.mediaType as string,
    byteSize: value.byteSize as number,
    width: value.width as number,
    height: value.height as number,
    ...(duration.durationMs === undefined ? {} : { durationMs: duration.durationMs }),
  }
}

export type GenerationOutputExpectation = {
  readonly kind?: ModelGenerationKind
  readonly count?: number
}

function parseOutputKind(value: unknown, expected?: ModelGenerationKind): ModelGenerationKind | undefined {
  if (value !== 'image' && value !== 'video' && value !== 'workflow') return undefined
  if (expected !== undefined && value !== expected) return undefined
  return value
}

function validArtifactList(value: unknown, count?: number): value is unknown[] {
  if (!Array.isArray(value)) return false
  if (value.length < 1 || value.length > MP005_GENERATION_LIMITS.maxCount) return false
  if (count !== undefined && value.length !== count) return false
  return true
}

function parseArtifacts(
  values: readonly unknown[],
  kind: ModelGenerationKind,
): ModelGenerationArtifact[] | undefined {
  const artifacts: ModelGenerationArtifact[] = []
  const versions = new Set<string>()
  for (let index = 0; index < values.length; index += 1) {
    const artifact = parseArtifact(values[index], index, kind)
    if (artifact === undefined || versions.has(artifact.platformVersionId)) return undefined
    versions.add(artifact.platformVersionId)
    artifacts.push(artifact)
  }
  return artifacts
}

export function parseGenerationOutput(
  value: unknown,
  expected?: GenerationOutputExpectation,
): ModelGenerationOutput | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => key !== 'kind' && key !== 'artifacts' && key !== 'draftPromotion'))
    return undefined
  const kind = parseOutputKind(value.kind, expected?.kind)
  if (kind === undefined) return undefined
  if (!validArtifactList(value.artifacts, expected?.count)) return undefined
  const artifacts = parseArtifacts(value.artifacts, kind)
  if (artifacts === undefined) return undefined
  if (value.draftPromotion === undefined) return { kind, artifacts }
  return promotedOutput(kind, artifacts, value.draftPromotion)
}

function promotedOutput(kind: ModelGenerationKind, artifacts: ModelGenerationArtifact[], raw: unknown) {
  const draftPromotion = parsePromotion(raw)
  if (
    kind !== 'video' ||
    !draftPromotion ||
    artifacts.length !== 1 ||
    artifacts[0]?.platformVersionId !== draftPromotion.platformVersionId
  )
    return
  return { kind, artifacts, draftPromotion }
}

export function artifactCategory(mediaType: string): 'image' | 'video' {
  return mediaType.startsWith('video/') ? 'video' : 'image'
}

function artifactExtension(mediaType: string): string {
  const subtype = mediaType.slice(mediaType.indexOf('/') + 1)
  const cleaned = subtype.replace(/[^a-z0-9]/gu, '').slice(0, 16)
  return cleaned.length === 0 ? 'bin' : cleaned
}

export function artifactFileName(platformVersionId: string, mediaType: string): string {
  return `generated-${platformVersionId}.${artifactExtension(mediaType)}`
}

export function artifactAssetName(mediaType: string, index: number): string {
  return artifactCategory(mediaType) === 'video' ? `生成视频 ${index + 1}` : `生成图片 ${index + 1}`
}

async function resolveElements(store: AssetStore, scope: SampleScope, items: VideoElement[]) {
  const elements = []
  for (const [index, { references, ...fields }] of items.entries()) {
    const samples = []
    for (const ref of references) {
      try {
        samples.push({ sample: await resolveAuthorizedSample(store, scope, ref.assetId, ref.versionId) })
      } catch (e) {
        if (e instanceof AccessError && e.status === 403)
          throw new AccessError(
            e.code,
            '第 ' + (index + 1) + ' 个元素的素材已断开或未授权',
            e.status,
            e.reason,
          )
        throw e
      }
    }
    elements.push({ ...fields, references: samples })
  }
  return elements
}
export function generationMedia({ generation }: ModelGenerationPlatformInput) {
  const refs = generation.references.map((r) => r.sample.mediaType)
  const extra = generation.elements?.flatMap((e) => e.references.map((r) => r.sample.mediaType)) ?? []
  return refs.concat(extra)
}

async function resolveReferences(
  store: AssetStore,
  scope: SampleScope,
  submission: ModelGenerationSubmission,
) {
  const references: PlatformGenerationReference[] = []
  for (const reference of submission.references) {
    const sample = await resolveAuthorizedSample(store, scope, reference.assetId, reference.versionId)
    references.push({
      role: reference.role,
      sample,
      ...(reference.realPerson === undefined ? {} : { realPerson: reference.realPerson }),
      ...(reference.assetUri === undefined ? {} : { assetUri: reference.assetUri }),
    })
  }
  return references
}
