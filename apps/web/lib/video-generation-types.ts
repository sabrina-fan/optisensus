import type { CameraControl } from './camera/camera-control.ts'
import type { ModelCapability, ModelInvocation } from './model-settings-model.ts'

export const VIDEO_REFERENCE_ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
  'mask',
] as const

export type VideoReferenceRole = (typeof VIDEO_REFERENCE_ROLES)[number]

export const VIDEO_REFERENCE_ROLE_LABELS: Readonly<Record<VideoReferenceRole, string>> = {
  reference: '参考素材',
  first_frame: '首帧',
  last_frame: '尾帧',
  video_reference: '参考视频',
  audio_reference: '参考音频',
  mask: '遮罩',
}

export type VideoAsset = {
  id: string
  name: string
  category: string
  status: string
  contentType: string
  versionId: string
  fileName: string
  byteSize: number
  versionNumber: number
  sha256: string
}

export type VideoModelPolicy = {
  profile: ModelCapability
  roles: VideoReferenceRole[]
  maxReferences: number
  maxCount: number
  aspectRatios: string[]
  resolutions?: string[]
  supportsAudio: boolean
  supportsNegativePrompt: boolean
}

export type VideoReferenceDraft = {
  id: string
  role: string
  assetId: string
}

export type VideoFormDraft = {
  camera?: CameraControl
  purpose?: string
  profileKey: string
  parameterValues: Record<string, string | boolean>
  aspectRatio: string
  count: number
  references: VideoReferenceDraft[]
}

export type VideoGenerationReference = {
  role: VideoReferenceRole
  assetId: string
  versionId: string
}

export type VideoGenerationRequestBody = {
  elements?: {
    name: string
    role: string
    description?: string
    references: { assetId: string; versionId: string }[]
  }[]
  shots?: { prompt: string; durationSec: number }[]
  sourceDraft?: { invocationId: string; platformVersionId: string }
  expectedModel?: { modelId: string; configVersion: number }
  purpose: 'media.generate' | 'video.generate'
  profileKey: string
  idempotencyKey: string
  parameters: Record<string, unknown>
  kind: 'video'
  aspectRatio?: string
  resolution?: string
  count: number
  references?: VideoGenerationReference[]
}

export type VideoGenerationArtifact = {
  index: number
  platformVersionId: string
  digest: string
  mediaType: string
  byteSize: number
  width: number
  height: number
  durationMs?: number
}

export type VideoGenerationOutput = {
  kind: string
  artifacts: VideoGenerationArtifact[]
}

export type VideoRegisteredVersion = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  versionNumber: number
  createdAt: string
}

export type VideoRegistration = {
  index: number
  assetId: string
  assetName: string
  version: VideoRegisteredVersion
}

export type VideoGenerationResult = {
  fee?: import('./video-price.ts').VideoFee
  invocation: ModelInvocation
  generation: VideoGenerationOutput | null
  registered: VideoRegistration[]
}

export type VideoSubmitResult = VideoGenerationResult & { replayed: boolean }

export type VideoPreflightPlan = {
  profileKey: string
  configVersion: number
  kind: string
  parameters: Record<string, unknown>
  references: {
    role: string
    assetId: string
    versionId: string
    mediaType: string
  }[]
  aspectRatio?: string
  resolution?: string
  count: number
}

export type VideoTaskStatus = 'submitting' | 'pending' | 'succeeded' | 'failed' | 'recovering' | 'cancelled'

export type VideoTaskError = { code: string; message: string }

export type VideoTaskRecord = {
  fee?: import('./video-price.ts').VideoFee
  id: string
  idempotencyKey: string
  createdAt: string
  updatedAt: string
  status: VideoTaskStatus
  provider?: string
  profileDisplayName: string
  request: VideoGenerationRequestBody
  replayed: boolean
  invocation: ModelInvocation | null
  generation: VideoGenerationOutput | null
  registered: VideoRegistration[]
  error: VideoTaskError | null
}

export type VideoReadGrant = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type VideoNotice = { tone: 'ok' | 'error'; text: string }

export const VIDEO_TASK_STATUS_LABELS: Readonly<Record<VideoTaskStatus, string>> = {
  submitting: '提交中',
  pending: '生成中',
  succeeded: '已完成',
  failed: '生成失败',
  recovering: '待恢复',
  cancelled: '已取消',
}

export function isVideoPurpose(value: unknown): value is VideoGenerationRequestBody['purpose'] {
  return value === 'media.generate' || value === 'video.generate'
}
