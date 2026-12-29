import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'

export type GenerationBase = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  platform: AssetsPlatformStub
  models: Mp005Simulator
  media: Mp003Simulator
  task: JmTaskView
  modelId: string
  profileKey: string
  operationOffset: number
  requestOffset: number
}

export type GenerationReferenceView = {
  role: 'reference' | 'first_frame' | 'last_frame' | 'video_reference' | 'audio_reference'
  label:
    | 'person'
    | 'voice'
    | 'tail_frame'
    | 'previous_segment'
    | 'product'
    | 'location'
    | 'wardrobe'
    | 'first_segment_wardrobe'
  platformVersionId: string
  digest: string
  mediaType: string
  segmentIndex?: number
  referenceId?: string
  referenceRevision?: number
  extractionId?: string
  holderId?: string
  sourceVersionId?: string
  cropVersion?: string
}

type GenerationContinuityView = {
  outfitMode: string
  outfitCustom: string
  previousOutfitMode: string | null
  previousOutfitCustom: string | null
  sameOutfit: boolean
  previousSegmentIndex: number | null
  previousVersionId: string | null
  referenceIncluded: boolean
}

type GenerationArtifactView = {
  platformVersionId: string
  digest: string
  mediaType: string
  byteSize: number
  width: number
  height: number
  durationMs: number | null
}

export type GenerationAttemptView = {
  attemptId: string
  segmentIndex: number
  mode: 'generate' | 'replace'
  status:
    | 'submitting'
    | 'pending'
    | 'running'
    | 'succeeded'
    | 'failed'
    | 'uncertain'
    | 'cancelled'
    | 'stopped'
    | 'superseded'
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  profileKey: string
  configVersion: number
  modelId: string
  durationSec: number
  prompt: string
  parameters: Record<string, unknown>
  references: GenerationReferenceView[]
  continuity: GenerationContinuityView | null
  invocationId: string | null
  providerRequestId: string | null
  idempotencyKey: string
  errorCode: string | null
  errorMessage: string | null
  stopRequested: boolean
  versionId: string | null
  versionNumber: number | null
  reservedAmount?: number | null
  artifact: GenerationArtifactView | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type GenerationView = {
  taskId: string
  taskVersion: number
  stopped: boolean
  stoppedAt: string | null
  stopReason: string | null
  activeJimeng?: true
  activeAttemptId: string | null
  attempts: GenerationAttemptView[]
}

export type GenerationResponse = {
  status: 'ok'
  replayed?: boolean
  generation: GenerationView
  attempt?: GenerationAttemptView
}

export type TailFrameView = {
  source: {
    file_name: string
    content_type: string
    byte_size: number
    sha256: string
    width: number
    height: number
    bound_at: string
  } | null
  cache: {
    content_type: 'image/png'
    byte_size: number
    image_sha256: string
    source_sha256: string
    width: number
    height: number
  } | null
  cache_ready: boolean
  invalidated_at: string | null
  invalidation_reason: string | null
  history: { event: string; reason: string | null; at: string }[]
}
