import type { CameraControl } from './camera/camera-control.ts'
import type { ModelCapability, ModelInvocation, ModelUsage } from './model-settings-types.ts'

export type ImageCreationWorkspaceOption = {
  storageScope: string
  id: string
  name: string
  role: string
  canWrite: boolean
}

export type ImageCreationProjectOption = {
  id: string
  name: string
  updatedAt: string
  canWrite: boolean
}

export type ImageCreationAsset = {
  id: string
  name: string
  versionId: string
  contentType: string
  byteSize: number
  digest: string
}

export type ImageCreationReference = {
  assetId: string
  versionId: string
  name: string
  contentType: string
}

export type ImageCreationDraft = {
  panorama?: boolean
  camera?: CameraControl
  prompt: string
  profileKey: string
  aspectRatio: string
  countInput: string
  references: ImageCreationReference[]
}

export type ImageCreationUsage = ModelUsage

export type ImageCreationArtifact = {
  index: number
  platformVersionId: string
  digest: string
  mediaType: string
  byteSize: number
  width: number
  height: number
}

export type ImageCreationRegistered = {
  index: number
  assetId: string
  assetName: string
  versionId: string
  digest: string
  byteSize: number
  contentType: string
  versionNumber: number
}

export type ImageCreationGeneration = {
  kind: 'image'
  artifacts: ImageCreationArtifact[]
}

export type ImageCreationRequest = {
  lookupOnly?: true
  split?: { id: string; index: number; total: number }
  quality?: string
  resolution?: string
  modelId?: string
  configVersion?: number
  prompt: string
  profileKey: string
  aspectRatio: string
  count: number
  references: ImageCreationReference[]
}

export type ImageCreationError = {
  code: string
  message: string
}

export type ImageCreationValidation =
  | { ok: true; request: ImageCreationRequest; profile: ModelCapability }
  | { ok: false; error: ImageCreationError }

export type ImageCreationTaskStatus = 'pending' | 'succeeded' | 'failed' | 'uncertain'

export type ImageCreationTask = {
  id: string
  idempotencyKey: string
  status: ImageCreationTaskStatus
  createdAt: string
  updatedAt: string
  snapshot: ImageCreationRequest
  invocationId?: string
  invocation?: ModelInvocation
  generation?: ImageCreationGeneration
  registered?: ImageCreationRegistered[]
  usage?: ImageCreationUsage | null
  error?: ImageCreationError
  replayed?: boolean
}

export type ImageCreationApiResult<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'rejected' | 'uncertain'; error: ImageCreationError }

export type ImageCreationStoredState = {
  version: 1
  draft: ImageCreationDraft
  tasks: ImageCreationTask[]
}
