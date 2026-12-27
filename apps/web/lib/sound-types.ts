export type SoundProfile = 'natural' | 'soft' | 'off'
export type SoundActionKind = 'tap' | 'swipe' | 'pop' | 'chime'

export type SoundAssetRef = {
  assetId: string
  versionId: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
}

type SoundTimeline = {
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

type SoundShot = {
  index: number
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  muted: boolean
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

type SoundCatalogEntry = {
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

type SoundCueRecord = {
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

type SoundResolvedExternal = {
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

type SoundMusicSpec = {
  formatVersion: number
  id: string
  version: number
  title: string
  bpm: number
  beatsPerBar: number
  beatsPerChord: number
  key: string
  scale: string
  progression: number[]
  seed: number
  sampleRate: number
  channels: number
}

type SoundMusicPlan = {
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

export type SoundSnapshot = {
  formatVersion: number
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

type SoundSummary = {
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

type SoundTrackStats = {
  present: boolean
  rmsDb: number
  peakDb: number
  samples: number
}

type SoundMixCueAnalysis = {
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

type SoundShotMixAnalysis = {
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

type SoundMixAnalysis = {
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

type SoundOutputProbe = {
  formatName: string
  durationSeconds: number
  sizeBytes: number
  video: {
    codec: string
    width: number
    height: number
    fps: number
    frameCount: number
    pixelFormat: string
    durationSeconds: number
  }
  audio: {
    codec: string
    sampleRate: number
    channels: number
    durationSeconds: number
  }
}

export type SoundVerification = {
  ok: boolean
  failures: string[]
  checks: Record<string, boolean>
}

export type SoundExportRecord = {
  id: string
  revision: number
  revisionId: string
  editorRevision: number
  planDigest: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  createdAt: string
  playback: {
    url: string
    method: string
    expiresAt: string
    purpose: string
    versionId: string
  }
  result: {
    formatVersion: number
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
    frames: {
      count: number
      timestampsDigest: string
      pixelsDigest: string
    }
    verification: SoundVerification
  }
}

export type SoundRevisionDetail = {
  id: string
  revision: number
  editorRevision: number
  createdAt: string
  createdByUserId: string
  summary: SoundSummary
  snapshot: SoundSnapshot
  exports: SoundExportRecord[]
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
  revisions: SoundSummary[]
  active: SoundRevisionDetail | null
  plan: SoundSnapshot | null
  planEditorRevision: number | null
  exporter: string
  exports: SoundExportRecord[]
}

type SoundCompareShot = {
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
