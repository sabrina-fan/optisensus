import type { ModelCapabilityView } from '../mp-005-views.js'
import type { ModelGatewayService } from '../model-gateway.service.js'
import type { MediaRequest } from './media-action.js'

import type { GenerationKind, GenerationArgs } from './generation-fields.js'
export type GenerationArtifact = {
  assetId: string
  versionId: string
  digest: string
  mediaType: string
  byteSize: number
  width?: number
  height?: number
  durationMs?: number
}

export type GenerationExecution = {
  status: 'succeeded' | 'pending' | 'failed' | 'cancelled'
  taskId: string
  usageId: string | null
  code?: string
  artifacts: GenerationArtifact[]
}
export type GenerationInput = {
  req: MediaRequest
  models: ModelGatewayService
  profile: ModelCapabilityView
  kind: GenerationKind
  args: GenerationArgs
  references: {
    role: 'reference' | 'video_reference' | 'audio_reference'
    assetId: string
    versionId: string
  }[]
}
export type GenerationPlan = () => Promise<GenerationExecution>
