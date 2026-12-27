export type SoundProfile = 'natural' | 'soft' | 'off'
export type SoundActionKind = 'tap' | 'swipe' | 'pop' | 'chime'
export type SoundLicense = 'CC0-1.0' | 'CC-BY-4.0'

export type SoundScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type SoundTimeline = {
  bookShotEnds?: number[]
  assetId: string
  versionId: string
  name: string
  fileName: string
  sha256: string
  byteSize: number
  width: number
  height: number
  fps: number
  frameCount: number
  durationSeconds: number
}

export type SoundShot = {
  index: number
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  muted: boolean
}

export type SoundExternalInput = {
  actionId: string
  assetId: string
  versionId: string
  source: string
  license: string
  author?: string
}

export type SoundResolvedExternal = {
  actionId: string
  assetId: string
  versionId: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
  source: string
  license: string
  author: string
}

export type SoundAssetRef = {
  assetId: string
  versionId: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
}

export type SoundActionRecord = {
  id: string
  shotIndex: number
  frame: number
  timeSeconds: number
  kind: SoundActionKind
  label: string
  intensity: 'primary' | 'secondary'
  softEligible: boolean
  builtin: boolean
  catalogId: string
  source: string
  author: string
  license: string
  naturalGainDb: number
  softGainDb: number
  active: boolean
  muted: boolean
  asset?: SoundAssetRef
}

export type SoundCatalogEntry = {
  catalogId: string
  builtin: boolean
  kind: SoundActionKind
  label: string
  source: string
  author: string
  license: string
  assetId?: string
  versionId?: string
  fileName?: string
  contentType?: string
  sha256?: string
  byteSize?: number
}

export type SoundCueRecord = {
  id: string
  actionId: string
  shotIndex: number
  frame: number
  startSeconds: number
  sampleStart: number
  kind: SoundActionKind
  label: string
  builtin: boolean
  softEligible: boolean
  catalogId: string
  source: string
  author: string
  license: string
  gainDb: number
  fadeSeconds: number
  durationSeconds: number
  asset?: SoundAssetRef
}

export type SoundMusicSpec = {
  formatVersion: 1
  id: string
  version: number
  title: string
  bpm: number
  beatsPerBar: number
  beatsPerChord: number
  key: string
  scale: string
  progression: readonly number[]
  seed: number
  sampleRate: number
  channels: number
}

export type SoundMusicPlan = {
  spec: SoundMusicSpec
  frames: number
  fps: number
  sampleRate: number
  samples: number
  durationSeconds: number
  bars: number
  baseGain: number
  duckGain: number
  targetRmsDb: number
}

export type SoundPlanPayload = {
  formatVersion: 1
  editorRevision: number
  timeline: SoundTimeline
  profile: SoundProfile
  mutedShots: number[]
  shots: SoundShot[]
  actions: SoundActionRecord[]
  cues: SoundCueRecord[]
  music: SoundMusicPlan
  catalog: SoundCatalogEntry[]
  externalSounds: SoundResolvedExternal[]
  planDigest: string
}

export type SoundSnapshot = SoundPlanPayload

export type SoundRevisionSummary = {
  revision: number
  editorRevision: number
  profile: SoundProfile
  profileLabel: string
  description: string
  createdAt: string
  createdByUserId: string
  planDigest: string
  mutedShots: number[]
  actionCount: number
  activeCueCount: number
  externalCount: number
  durationSeconds: number
  frameCount: number
  fps: number
  sources: SoundCatalogEntry[]
  music: {
    id: string
    version: number | null
    title: string
    bpm: number | null
    key: string | null
    samples: number
    frames: number
    fps: number
    durationSeconds: number
  }
}

export type SoundRevisionRecord = {
  id: string
  scope: SoundScope
  revision: number
  editorRevision: number
  snapshot: SoundSnapshot
  summary: SoundRevisionSummary
  createdByUserId: string
  createdAt: string
}

export type SoundTrackStats = {
  present: boolean
  rmsDb: number
  peakDb: number
  samples: number
}

export type SoundMixCueAnalysis = {
  actionId: string
  shotIndex: number
  frame: number
  sampleStart: number
  builtin: boolean
  source: string
  license: string
  gainDb: number
  appliedGainDb: number
  localDuckDb: number
  renderedSamples: number
}

export type SoundShotMixAnalysis = {
  index: number
  fromFrame: number
  toFrame: number
  startSample: number
  endSample: number
  mix: SoundTrackStats
  voice: SoundTrackStats
  music: SoundTrackStats
  foley: SoundTrackStats
  cueCount: number
}

export type SoundMixAnalysis = {
  sampleRate: number
  channels: number
  voiceSamples: number
  voice: SoundTrackStats
  music: SoundTrackStats
  foley: SoundTrackStats
  bed: SoundTrackStats
  mix: SoundTrackStats
  voiceToBedDb: number
  voicePreserved: boolean
  voicePaddedSamples: number
  limitedSamples: number
  cues: SoundMixCueAnalysis[]
  shots: SoundShotMixAnalysis[]
}

export type SoundMixResult = {
  mixed: Float32Array
  shots: SoundShotMixAnalysis[]
  analysis: SoundMixAnalysis
}

type SoundOutputVideo = {
  codec: string
  width: number
  height: number
  fps: number
  frameCount: number
  pixelFormat: string
  durationSeconds: number
}

type SoundOutputAudio = {
  codec: string
  sampleRate: number
  channels: number
  durationSeconds: number
}

export type SoundOutputProbe = {
  formatName: string
  durationSeconds: number
  sizeBytes: number
  video: SoundOutputVideo
  audio: SoundOutputAudio
}

export type SoundVerification = {
  ok: boolean
  failures: string[]
  checks: Record<string, boolean>
}

export type SoundFrameSignature = {
  count: number
  timestampsDigest: string
  pixelsDigest: string
}

export type SoundRenderResult = {
  formatVersion: 1
  editorRevision: number
  planDigest: string
  profile: SoundProfile
  timeline: SoundTimeline
  shots: SoundShot[]
  music: {
    specId: string
    version: number | null
    title: string
    bpm: number | null
    key: string | null
    frames: number
    fps: number
    samples: number
    durationSeconds: number
  }
  mix: SoundMixAnalysis
  output: SoundOutputProbe
  frames: SoundFrameSignature
  verification: SoundVerification
}

export type SoundExportRecord = {
  id: string
  scope: SoundScope
  revision: number
  revisionId: string
  editorRevision: number
  planDigest: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  result: SoundRenderResult
  createdByUserId: string
  createdAt: string
}

export type SoundCompareShot = {
  index: number
  fromFrame: number
  toFrame: number
  startSample: number
  endSample: number
  samples: number
  diffRms: number
  diffRmsDb: number | null
  diffFraction: number
  correlation: number
}

export type SoundComparison = {
  ok: boolean
  leftExportId: string
  rightExportId: string
  leftRevision: number
  rightRevision: number
  leftProfile: SoundProfile
  rightProfile: SoundProfile
  videoFramesEqual: boolean
  timestampsEqual: boolean
  pixelsEqual: boolean
  identical: boolean
  diffLocalized: boolean
  dominantShot: number | null
  changedShots: number[]
  samplesCompared: number
  totalDiffRms: number
  totalDiffRmsDb: number | null
  shots: SoundCompareShot[]
  checks: Record<string, boolean>
}

export type SoundExportView = SoundExportRecord & {
  playback: {
    url: string
    method: string
    expiresAt: string
    purpose: string
    versionId: string
  }
}

export type SoundRevisionDetail = {
  id: string
  revision: number
  editorRevision: number
  createdAt: string
  createdByUserId: string
  summary: SoundRevisionSummary
  snapshot: SoundSnapshot
  exports: SoundExportView[]
}

export type SoundState = {
  initialized: boolean
  currentRevision: number | null
  editor: {
    initialized: boolean
    revision: number | null
    fps: number | null
    frameCount: number | null
    durationSeconds: number | null
  }
  revisions: SoundRevisionSummary[]
  active: SoundRevisionDetail | null
  plan: SoundSnapshot | null
  planEditorRevision: number | null
  exporter: 'server-ffmpeg'
  exports: SoundExportView[]
}
