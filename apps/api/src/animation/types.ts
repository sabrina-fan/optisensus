import type { AnimationLook } from '../render/card-look.ts'
export type { AnimationLook } from '../render/card-look.ts'
import type { RenderManifest } from '../render/engine-types.ts'
import type { RenderEngineId } from '../render/license.ts'

export type AnimationImageType = 'image/png' | 'image/jpeg'

export type AnimationTimeline = {
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
}

export type AnimationAssetSnapshot = {
  assetId: string
  versionId: string
  name: string
  kind: 'image'
  contentType: AnimationImageType
  fileName: string
  sha256: string
  byteSize: number
}

type AnimationInputSnapshot = {
  path: string
  kind: 'image'
  asset: AnimationAssetSnapshot
}

type AnimationTemplateSnapshot = {
  templateId: string
  version: number
  name: string
  kind: 'editing-style'
  snapshotHash: string
  snapshot: AnimationTemplateDocument
}

export type AnimationTemplateDocument = {
  format: 'optisensus.animation-template@1'
  recipe: { id: string; version: number }
  effect: string
  title: string
  font: { family: string }
  audio: { mode: 'silent' }
}

export type AnimationSnapshotPayload = {
  look?: AnimationLook
  formatVersion: 1
  recipe: { id: string; version: number }
  engine: RenderEngineId
  renderTemplate: { id: string; version: number }
  effect: string
  title: string
  font: { family: string }
  audio: { mode: 'silent' }
  input: AnimationInputSnapshot
  timeline: AnimationTimeline
  timeoutMs: number
  template: AnimationTemplateSnapshot
}

export type AnimationScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type AnimationSnapshotRecord = {
  id: string
  scope: AnimationScope
  snapshotDigest: string
  snapshot: AnimationSnapshotPayload
  createdByUserId: string
  createdAt: string
}

export type AnimationMode = 'preview' | 'final'

export type AnimationRenderRecord = {
  id: string
  scope: AnimationScope
  snapshotId: string
  snapshotDigest: string
  mode: AnimationMode
  recipeDigest: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  manifest: RenderManifest
  verification: AnimationVerification
  createdByUserId: string
  createdAt: string
}

export type AnimationVerificationCheck =
  | 'snapshotDigest'
  | 'manifest'
  | 'renderRecipeDigest'
  | 'recipeVersion'
  | 'engine'
  | 'templateVersion'
  | 'effect'
  | 'input'
  | 'timeline'
  | 'output'
  | 'outputBytes'
  | 'audio'
  | 'font'
  | 'fragment'
  | 'sandbox'
  | 'license'
  | 'storedRecord'

export type AnimationVerification = {
  ok: boolean
  snapshotDigest: string
  recipeDigest: string
  outputSha256: string
  outputBytes: number
  checks: Record<AnimationVerificationCheck, boolean>
  failures: string[]
}

export type AnimationConsistencyCheck =
  | 'sameSnapshot'
  | 'sameRecipe'
  | 'sameTemplateVersion'
  | 'sameEffect'
  | 'sameTimeline'
  | 'sameInput'
  | 'sameOutputSpec'
  | 'sameOutput'
  | 'sameVersions'
  | 'previewVerified'
  | 'finalVerified'

export type AnimationRenderComparison = {
  renderId: string
  mode: AnimationMode
  snapshotId: string
  snapshotDigest: string
  recipeDigest: string
  template: { id: string; version: number }
  effect: string
  timeline: AnimationTimeline
  inputSha256: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  verificationOk: boolean
  createdAt: string
}

export type AnimationConsistency = {
  ok: boolean
  snapshotId: string
  snapshotDigest: string
  recipeDigest: string
  template: { templateId: string; version: number; snapshotHash: string }
  effect: string
  timeline: AnimationTimeline
  checks: Record<AnimationConsistencyCheck, boolean>
  failures: string[]
  preview: AnimationRenderComparison
  final: AnimationRenderComparison
}
