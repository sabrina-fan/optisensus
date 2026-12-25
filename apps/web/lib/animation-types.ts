type AnimationRecipeLimits = {
  minDimension: number
  maxWidth: number
  maxHeight: number
  maxPixels: number
  minFps: number
  maxFps: number
  minFrames: number
  maxFrames: number
  maxDurationSeconds: number
  maxImageBytes: number
}

export type AnimationRecipeView = {
  id: string
  version: number
  label: string
  description: string
  engine: string
  renderTemplate: { id: string; version: number }
  input: { kind: string; contentTypes: string[] }
  effect: { id: string; label: string }
  font: { family: string; license: string }
  audio: { mode: string }
  timeoutMs: number
  limits: AnimationRecipeLimits
}

export type AnimationTemplateSummary = {
  templateId: string
  name: string
  kind: string
  workbench: string
  latestVersion: number
  status: 'active' | 'retired'
}

export type AnimationAssetOption = {
  assetId: string
  versionId: string
  name: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
}

export type AnimationTimeline = {
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
}

export type AnimationTemplateDocument = {
  format: string
  recipe: { id: string; version: number }
  effect: string
  title: string
  font: { family: string }
  audio: { mode: string }
}

type AnimationTemplateSnapshot = {
  templateId: string
  version: number
  name: string
  kind: string
  snapshotHash: string
  snapshot: AnimationTemplateDocument
}

export type AnimationSnapshotView = {
  snapshotId: string
  snapshotDigest: string
  createdAt: string
  createdByUserId: string
  formatVersion: number
  recipe: { id: string; version: number; label: string }
  engine: string
  renderTemplate: { id: string; version: number }
  effect: string
  title: string
  font: { family: string }
  audio: { mode: string }
  input: {
    path: string
    kind: string
    asset: {
      assetId: string
      versionId: string
      name: string
      kind: string
      contentType: string
      fileName: string
      sha256: string
      byteSize: number
    }
  }
  timeline: AnimationTimeline
  timeoutMs: number
  template: AnimationTemplateSnapshot
}

export const ANIMATION_VERIFICATION_CHECKS = [
  'snapshotDigest',
  'manifest',
  'renderRecipeDigest',
  'recipeVersion',
  'engine',
  'templateVersion',
  'effect',
  'input',
  'timeline',
  'output',
  'outputBytes',
  'audio',
  'font',
  'fragment',
  'sandbox',
  'license',
  'storedRecord',
] as const

export type AnimationVerificationCheck = (typeof ANIMATION_VERIFICATION_CHECKS)[number]

export type AnimationVerification = {
  ok: boolean
  snapshotDigest: string
  recipeDigest: string
  outputSha256: string
  outputBytes: number
  checks: Record<AnimationVerificationCheck, boolean>
  failures: string[]
}

export const ANIMATION_CONSISTENCY_CHECKS = [
  'sameSnapshot',
  'sameRecipe',
  'sameTemplateVersion',
  'sameEffect',
  'sameTimeline',
  'sameInput',
  'sameOutputSpec',
  'sameOutput',
  'sameVersions',
  'previewVerified',
  'finalVerified',
] as const

export type AnimationConsistencyCheck = (typeof ANIMATION_CONSISTENCY_CHECKS)[number]

type AnimationRenderComparison = {
  renderId: string
  mode: 'preview' | 'final'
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

type AnimationPlayback = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

type AnimationRenderManifest = {
  format: string
  version: number
  ok: boolean
  recipeDigest: string
  engine: string
  template: { id: string; version: number }
  versions: {
    recipe: string
    template: string
    engine: string
    engineVersion: string
    ffmpeg: string
    ffprobe: string
    chromium: string | null
    node: string
    sandbox: string
  }
  input: { path: string; sha256: string; bytes: number; kind: string; unchanged: boolean }
  font?: {
    requested: string
    rendered: string[]
    matched: boolean
    fallback: boolean
    approved: boolean
    license: string
  }
  output: {
    width: number
    height: number
    fps: number
    frames: number
    durationSeconds: number
    videoCodec: string
    pixelFormat: string
    fileName: string
    sha256: string
    bytes: number
    audio: { codec: string; sampleRate: number; channels: number; durationSeconds: number; mode: string }
  }
  sandbox: {
    plan: Record<string, unknown>
    runtime: {
      envKeys: string[]
      scratchCleaned: boolean
      stageCleaned: boolean
      networkBlocked: string[]
      originalUnchanged: boolean
    }
  }
  checks: Record<string, boolean>
  license: {
    engine: string
    license: { approved: boolean; state: string; basis?: string }
    runtime: { implemented: boolean; available: boolean; executable: boolean; executed: boolean }
    blockedCode?: string
  }
}

export type AnimationRenderView = {
  renderId: string
  snapshotId: string
  snapshotDigest: string
  mode: 'preview' | 'final'
  recipeDigest: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  template: { id: string; version: number }
  output: {
    width: number
    height: number
    fps: number
    frames: number
    durationSeconds: number
    videoCodec: string
    pixelFormat: string
    audio: { codec: string; sampleRate: number; channels: number; durationSeconds: number; mode: string }
  }
  manifest: AnimationRenderManifest
  verification: AnimationVerification
  createdByUserId: string
  createdAt: string
  font?: {
    requested: string
    rendered: string[]
    matched: boolean
    fallback: boolean
    approved: boolean
    license: string
  }
  playback?: AnimationPlayback
}

export type AnimationSnapshotDetail = {
  snapshot: AnimationSnapshotView
  renders: AnimationRenderView[]
}

export type AnimationOutputForm = {
  width: number
  height: number
  fps: number
  frames: number
}
