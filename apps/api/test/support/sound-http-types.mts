export type SoundShotView = {
  index: number
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  muted: boolean
}

export type SoundActionView = {
  id: string
  shotIndex: number
  frame: number
  timeSeconds: number
  kind: string
  label: string
  intensity: string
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
  asset?: { assetId: string; versionId: string; sha256: string; byteSize: number; contentType: string }
}

export type SoundCueView = {
  id: string
  actionId: string
  shotIndex: number
  frame: number
  startSeconds: number
  sampleStart: number
  kind: string
  builtin: boolean
  softEligible: boolean
  catalogId: string
  source: string
  author: string
  license: string
  gainDb: number
  durationSeconds: number
  asset?: { assetId: string; versionId: string; sha256: string; byteSize: number; contentType: string }
}

export type SoundSnapshotView = {
  formatVersion: number
  editorRevision: number
  profile: 'natural' | 'soft' | 'off'
  mutedShots: number[]
  planDigest: string
  shots: SoundShotView[]
  actions: SoundActionView[]
  cues: SoundCueView[]
  catalog: {
    catalogId: string
    builtin: boolean
    kind: string
    source: string
    author: string
    license: string
    assetId?: string
    versionId?: string
  }[]
  externalSounds: {
    actionId: string
    source: string
    license: string
    author: string
    assetId: string
    versionId: string
  }[]
  timeline: { assetId: string; versionId: string; fps: number; frameCount: number; durationSeconds: number }
  music: {
    spec: { id: string; version: number; bpm: number; key: string; sampleRate: number; channels: number }
    frames: number
    fps: number
    samples: number
    durationSeconds: number
  }
}

export type SoundMixView = {
  sampleRate: number
  channels: number
  voiceSamples: number
  voice: { present: boolean; rmsDb: number; peakDb: number; samples: number }
  music: { present: boolean; rmsDb: number; peakDb: number; samples: number }
  foley: { present: boolean; rmsDb: number; peakDb: number; samples: number }
  bed: { present: boolean; rmsDb: number; peakDb: number; samples: number }
  mix: { present: boolean; rmsDb: number; peakDb: number; samples: number }
  voiceToBedDb: number
  voicePreserved: boolean
  voicePaddedSamples: number
  limitedSamples: number
  cues: {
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
  }[]
  shots: {
    index: number
    fromFrame: number
    toFrame: number
    voice: { rmsDb: number }
    music: { rmsDb: number }
    foley: { rmsDb: number }
    cueCount: number
  }[]
}

export type SoundExportView = {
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
  playback: { url: string; method: string; versionId: string; purpose: string }
  result: {
    formatVersion: number
    profile: 'natural' | 'soft' | 'off'
    planDigest: string
    mix: SoundMixView
    output: {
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
      audio: { codec: string; sampleRate: number; channels: number; durationSeconds: number }
    }
    frames: { count: number; timestampsDigest: string; pixelsDigest: string }
    verification: { ok: boolean; failures: string[]; checks: Record<string, boolean> }
  }
}

export type SoundSummaryView = {
  revision: number
  editorRevision: number
  profile: 'natural' | 'soft' | 'off'
  profileLabel: string
  description: string
  mutedShots: number[]
  actionCount: number
  activeCueCount: number
  externalCount: number
  durationSeconds: number
  frameCount: number
  fps: number
  sources: SoundSnapshotView['catalog']
  music: {
    id: string
    version: number
    title: string
    bpm: number
    key: string
    samples: number
    frames: number
    fps: number
    durationSeconds: number
  }
}

export type SoundStateView = {
  initialized: boolean
  currentRevision: number | null
  editor: {
    initialized: boolean
    revision: number | null
    fps: number | null
    frameCount: number | null
    durationSeconds: number | null
  }
  revisions: SoundSummaryView[]
  active: {
    id: string
    revision: number
    editorRevision: number
    summary: SoundSummaryView
    snapshot: SoundSnapshotView
    exports: SoundExportView[]
  } | null
  plan: SoundSnapshotView | null
  planEditorRevision: number | null
  exporter: string
  exports: SoundExportView[]
}

export type SoundComparisonView = {
  ok: boolean
  leftExportId: string
  rightExportId: string
  leftRevision: number
  rightRevision: number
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
  shots: {
    index: number
    fromFrame: number
    toFrame: number
    samples: number
    diffRms: number
    diffRmsDb: number | null
    diffFraction: number
    correlation: number
  }[]
  checks: Record<string, boolean>
}
