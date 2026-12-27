import { createHash } from 'node:crypto'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import { MP003_CONTRACT } from '../mp-003-contract.ts'
import { readTourData } from './tour/segment-model.ts'
import type { JmFirstSegmentSource, JmSegment } from './types.ts'

export const JM_GENERATION_REFERENCE_ROLES = ['person', 'product', 'location', 'wardrobe'] as const
export type JmGenerationReferenceRole = (typeof JM_GENERATION_REFERENCE_ROLES)[number]
const JM_REFERENCE_ROLES = [...JM_GENERATION_REFERENCE_ROLES, 'scene_image'] as const
export type JmReferenceRole = (typeof JM_REFERENCE_ROLES)[number]

const JM_REFERENCE_STATUSES = ['active', 'removed'] as const
export type JmReferenceStatus = (typeof JM_REFERENCE_STATUSES)[number]

export const PERSON_MIN_VIDEO_PIXELS = 409_600
export const PERSON_MIN_CROP_EDGE = 64
export const WARDROBE_MIN_CROP_EDGE = 96
export const WARDROBE_MIN_OUTPUT_EDGE = 320
export const PERSON_MAX_SECONDS = 10
export const PERSON_MIN_SECONDS = 2
const WARDROBE_CACHE_VERSION = 'wardrobe-v1'

export const REFERENCE_LOCK_MESSAGE =
  '本轮已有花费、视频或提交记录，不能更换参考素材。请点击“在当前任务重新制作”或复制换装，原视频会保留'

export const WARDROBE_LOW_QUALITY_MESSAGE =
  '首段没有检测到足够清楚的单人上衣画面，请重新选取首段视频或服装参考图'

export type CropRegion = { x: number; y: number; width: number; height: number }
export type TrimRange = { start: number; duration: number }

export type PolicyResult<T> = { ok: true; value: T } | { ok: false; message: string }

const ROLE_ALIASES: Record<string, JmReferenceRole> = {
  scene_image: 'scene_image',
  person: 'person',
  person_reference: 'person',
  location: 'location',
  location_reference: 'location',
  product: 'product',
  product_reference: 'product',
  wardrobe: 'wardrobe',
  wardrobe_image: 'wardrobe',
}

export function normalizeReferenceRole(value: string): JmReferenceRole | null {
  const key = value.trim().toLowerCase()
  return Object.hasOwn(ROLE_ALIASES, key) ? (ROLE_ALIASES[key] ?? null) : null
}

export function isJmReferenceRole(value: string): value is JmReferenceRole {
  return (JM_REFERENCE_ROLES as readonly string[]).includes(value)
}

function referenceContentTypes(role: JmReferenceRole): readonly string[] {
  if (role === 'scene_image') return ['image/png', 'image/jpeg', 'image/webp']
  if (role === 'person') return ['video/mp4']
  if (role === 'wardrobe') return ['image/png', 'image/jpeg']
  return ['image/png', 'image/jpeg', 'video/mp4']
}

export function referenceContentTypeAllowed(role: JmReferenceRole, contentType: string): boolean {
  return referenceContentTypes(role).includes(contentType.trim().toLowerCase())
}

export function appliesToFirstSegment(role: JmReferenceRole, tour: boolean): boolean {
  return tour && (role === 'product' || role === 'location')
}

export function outfitKeyFromValues(
  mode: string | null | undefined,
  custom: string | null | undefined,
): string {
  const normalized = (mode ?? 'base').trim().toLowerCase() || 'base'
  const cleanCustom = (custom ?? '').trim().replace(/\s+/gu, ' ')
  return normalized === 'custom' ? `custom:${cleanCustom}` : `${normalized}:`
}

export function outfitKeyOf(segment: JmSegment): string {
  const tour = readTourData(segment)
  return tour ? outfitKeyFromValues(tour.outfit_mode, tour.outfit_custom) : 'base:'
}

export function cropVersionOf(region: CropRegion | null | undefined): string {
  const canonical = region ? `${region.x},${region.y},${region.width},${region.height}` : 'full'
  return `crop-${createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16)}`
}

export type JmWardrobeCacheScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench?: string
}

export function wardrobeCacheKey(input: {
  userId: string
  scope: JmWardrobeCacheScope
  sourceSha256: string
  cropVersion: string
  policyFingerprint?: string
}): string {
  const material = [
    WARDROBE_CACHE_VERSION,
    input.userId,
    input.scope.ownerNamespace,
    input.scope.workspaceId,
    input.scope.workbench ?? '',
    input.scope.projectId,
    input.sourceSha256,
    input.cropVersion,
    input.policyFingerprint ?? '',
  ].join('\n')
  const digest = createHash('sha256').update(material, 'utf8').digest('hex')
  return `${WARDROBE_CACHE_VERSION}-${digest}`
}

export function wardrobePolicyFingerprint(input: {
  readonly sampleMs?: number | undefined
  readonly userId: string
  readonly scope: JmWardrobeCacheScope
  readonly source: JmFirstSegmentSource
  readonly cropVersion: string
  readonly outputWidth: number
  readonly outputHeight: number
}): string {
  const workbench = input.scope.workbench ?? ''
  return policyFingerprintOf({
    schema: { cache: 'jm-wardrobe-v1', mediaContract: MP003_CONTRACT.version },
    scope: {
      ownerNamespace: input.scope.ownerNamespace,
      workspaceId: input.scope.workspaceId,
      workbench,
      projectId: input.scope.projectId,
      userId: input.userId,
    },
    media: {
      kind: 'frame-source',
      sha256: input.source.sha256,
      byteSize: input.source.byteSize,
      width: input.source.width,
      height: input.source.height,
      contentType: input.source.contentType,
      cropVersion: input.cropVersion,
    },
    model: {
      operation: 'media.frame',
      contractVersion: MP003_CONTRACT.version,
      selection:
        input.sampleMs === undefined
          ? { strategy: 'head' }
          : { strategy: 'timestamp', sampleMs: input.sampleMs },
      output: {
        format: 'png',
        sizing: { mode: 'source' },
        width: input.outputWidth,
        height: input.outputHeight,
      },
    },
    timeGranularity: {
      unit: 'frame',
      contractVersion: MP003_CONTRACT.version,
      selection: input.sampleMs === undefined ? 'head' : 'timestamp',
    },
    authorizationBoundary: {
      action: 'jm.wardrobe.extract',
      state: 'active',
      authorized: true,
    },
    recipe: {
      id: input.sampleMs === undefined ? 'wardrobe-extract-v1' : 'face-shirt-v1',
      cropVersion: input.cropVersion,
      outputWidth: input.outputWidth,
      outputHeight: input.outputHeight,
    },
  })
}
