import { FRAME_MAX_ATTACHMENTS, timeMs, type FrameMapping, type FrameMediaTime } from './frame-jobs-types.ts'

export type FrameVersionKey = 'v1' | 'v2'

export type FrameSourcePreset = {
  readonly key: FrameVersionKey
  readonly displayName: string
  readonly marker: string
  readonly source: {
    readonly assetId: string
    readonly versionId: string
    readonly fileName: string
    readonly kind: string
    readonly marker: string
    readonly sha256: string
    readonly byteSize: number
    readonly objectVersion: string
    readonly width: number
    readonly height: number
  }
}

export const FRAME_MAPPING: FrameMapping = {
  version: 'cfr-a-mapping-v1',
  timeBaseNumerator: 1,
  timeBaseDenominator: 12000,
  frameIndex: 18,
  frameStartPts: 8640,
  frameEndPts: 9120,
}

export const FRAME_REQUEST_POINT: FrameMediaTime = {
  pts: 9000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 12000,
}

export const FRAME_OUTPUT = {
  format: 'jpeg',
  sizing: { mode: 'long-edge', maxLongEdge: 1280 },
  quality: 88,
} as const

const SHARED_FILE_NAME = 'cfr-a-sample.webm'

export const FRAME_SOURCE_PRESETS: Readonly<Record<FrameVersionKey, FrameSourcePreset>> = {
  v1: {
    key: 'v1',
    displayName: 'v1 原始片源',
    marker: 'CFR-A-SAMPLE-V1',
    source: {
      assetId: 'asset-cfr-a-v1',
      versionId: 'cfr-a-v1',
      fileName: SHARED_FILE_NAME,
      kind: 'sample',
      marker: 'CFR-A-SAMPLE-V1',
      sha256: 'b'.repeat(64),
      byteSize: 524_288,
      objectVersion: 'source-cfr-a-v1',
      width: 1920,
      height: 1080,
    },
  },
  v2: {
    key: 'v2',
    displayName: 'v2 换片（同名）',
    marker: 'CFR-A-SAMPLE-V2',
    source: {
      assetId: 'asset-cfr-a-v2',
      versionId: 'cfr-a-v2',
      fileName: SHARED_FILE_NAME,
      kind: 'sample',
      marker: 'CFR-A-SAMPLE-V2',
      sha256: 'c'.repeat(64),
      byteSize: 524_288,
      objectVersion: 'source-cfr-a-v2',
      width: 1920,
      height: 1080,
    },
  },
}

export const FRAME_VERSION_KEYS: readonly FrameVersionKey[] = ['v1', 'v2']

export type FrameAttachment = {
  readonly id: string
  readonly label: string
  readonly kind: 'existing' | 'current'
}

export function createInitialAttachments(): FrameAttachment[] {
  return [
    { id: 'existing-1', label: '既有附图 1（合成）', kind: 'existing' },
    { id: 'existing-2', label: '既有附图 2（合成）', kind: 'existing' },
  ]
}

function nextExistingAttachmentId(attachments: readonly FrameAttachment[]): string {
  const index = attachments.filter((entry) => entry.kind === 'existing').length + 1
  return `existing-${index}`
}

export function addExistingAttachment(attachments: readonly FrameAttachment[]): FrameAttachment[] {
  if (attachments.length >= FRAME_MAX_ATTACHMENTS) return [...attachments]
  const id = nextExistingAttachmentId(attachments)
  return [...attachments, { id, label: `既有附图（合成）`, kind: 'existing' }]
}

export type AttachBlockReason = 'none' | 'attachment_limit' | 'authorization_invalid' | 'read_only'

export function attachBlockReason(input: {
  attachmentsCount: number
  authorizationValid: boolean
  canWrite: boolean
}): AttachBlockReason {
  if (!input.canWrite) return 'read_only'
  if (!input.authorizationValid) return 'authorization_invalid'
  if (input.attachmentsCount >= FRAME_MAX_ATTACHMENTS) return 'attachment_limit'
  return 'none'
}

export function attachBlockMessage(reason: AttachBlockReason): string {
  if (reason === 'attachment_limit') {
    return `图片已满 ${FRAME_MAX_ATTACHMENTS} 张，请先移除一张后再附当前帧。`
  }
  if (reason === 'authorization_invalid') return '素材版本授权已失效，请重新授权后再附当前帧。'
  if (reason === 'read_only') return '只读成员不能新建取帧任务。'
  return ''
}

export function newFrameIntentKey(): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  return `cy-frame-${uuid}`
}

export type FrameJobBodyInput = {
  readonly intentKey: string
  readonly projectRevision: number
  readonly versionKey: FrameVersionKey
  readonly authorizationExpiresAt: string
  readonly attachmentsBefore: number
  readonly mapping?: FrameMapping
  readonly point?: FrameMediaTime
  readonly output?: typeof FRAME_OUTPUT
}

export function buildFrameJobBody(input: FrameJobBodyInput): Record<string, unknown> {
  const preset = FRAME_SOURCE_PRESETS[input.versionKey]
  const mapping = input.mapping ?? FRAME_MAPPING
  return {
    intentKey: input.intentKey,
    projectRevision: input.projectRevision,
    source: {
      assetId: preset.source.assetId,
      versionId: preset.source.versionId,
      fileName: preset.source.fileName,
      kind: preset.source.kind,
      marker: preset.source.marker,
      sha256: preset.source.sha256,
      byteSize: preset.source.byteSize,
      objectVersion: preset.source.objectVersion,
      authorizationExpiresAt: input.authorizationExpiresAt,
      width: preset.source.width,
      height: preset.source.height,
    },
    selection: { strategy: 'timestamp', point: input.point ?? FRAME_REQUEST_POINT },
    mapping,
    output: input.output ?? FRAME_OUTPUT,
    attachmentsBefore: input.attachmentsBefore,
  }
}

export function mappingStartMs(mapping: FrameMapping = FRAME_MAPPING): number | undefined {
  return timeMs({
    pts: mapping.frameStartPts,
    timeBaseNumerator: mapping.timeBaseNumerator,
    timeBaseDenominator: mapping.timeBaseDenominator,
  })
}

export function mappingEndMs(mapping: FrameMapping = FRAME_MAPPING): number | undefined {
  return timeMs({
    pts: mapping.frameEndPts,
    timeBaseNumerator: mapping.timeBaseNumerator,
    timeBaseDenominator: mapping.timeBaseDenominator,
  })
}

export function frameJobsBasePath(workspaceId: string, projectId: string): string {
  return `/api/cy/frame-jobs/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/frame-jobs`
}

export function frameJobUrl(
  base: string,
  jobId?: string,
  suffix?: 'reconcile' | 'events' | 'stream',
): string {
  const jobPart = jobId === undefined ? '' : `/${encodeURIComponent(jobId)}`
  if (suffix === undefined) return `${base}${jobPart}`
  if (suffix === 'reconcile') return `${base}${jobPart}/reconcile`
  if (suffix === 'events') return `${base}${jobPart}/events`
  return `${base}${jobPart}/events/stream`
}

export function sourceMarkerOf(versionId: string): string {
  if (versionId === FRAME_SOURCE_PRESETS.v1.source.versionId) return FRAME_SOURCE_PRESETS.v1.marker
  if (versionId === FRAME_SOURCE_PRESETS.v2.source.versionId) return FRAME_SOURCE_PRESETS.v2.marker
  return versionId
}

export function versionKeyOf(versionId: string): FrameVersionKey | undefined {
  return FRAME_VERSION_KEYS.find((key) => FRAME_SOURCE_PRESETS[key].source.versionId === versionId)
}
