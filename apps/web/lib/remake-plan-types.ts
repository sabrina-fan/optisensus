import type { DubSettings, PopostVoice } from './popost-types.ts'
export type ReplicaDub = {
  sound: 'dub'
  volume: number
  dub: DubSettings
  voice: PopostVoice
  recordings: (string | null)[]
}
export type ReplicaAudio = ReplicaDub | { sound: 'original' | 'silent'; volume: number }
export type RemakePlanEngine = {
  engine: 'self' | 'internal-popost'
  label: string
  license: {
    approved: boolean
    state: 'approved' | 'blocked'
    internalOnly: boolean
    basis: string
    evidenceRef: string
    approvedVersion?: string
    licenseNotice: string
  }
  runtime: { available: boolean }
}

type RemakeInterval = { beginMs: number; endMs: number }

export type RemakePlanVoiceAudit = {
  shortVoiceMissed: boolean
  shortVoiceIntervals: RemakeInterval[]
  musicFalsePositive: boolean
  musicRiskIntervals: RemakeInterval[]
  noValidVoice: boolean
  reviewRequired: boolean
  speechRate: number | null
  reasons: string[]
  notes: string[]
}

export type RemakePlanAnalysis = {
  frames: number
  fps: 30
  width: number
  height: number
  officialCuts: number
  extraCuts: number
  shotCount: number
  ocrEnabled: boolean
  depthJobId: string | null
  depthApplied: boolean
  sound: {
    hasAudio: boolean
    silent: boolean
    waveform: number[]
    speech: {
      analysisId: string
      status: string
      durationMs: number | null
      silence: { intervals: RemakeInterval[]; totalMs: number } | null
      voice: { intervals: RemakeInterval[]; totalMs: number } | null
      localVoice: { intervals: RemakeInterval[]; totalMs: number } | null
      voiceComparison: {
        overlapMs: number
        cloudVoiceMs: number
        localVoiceMs: number
        consistent: boolean
      } | null
      speechRate: { value: number | null; spokenCharacters: number; wordCount: number } | null
      review: { required: boolean; reasons: string[] } | null
    } | null
    voiceAudit: RemakePlanVoiceAudit | null
  }
  notes: string[]
}

export type RemakePlanShotReplacement = {
  assetId: string
  versionId: string
  objectVersion: string
  sha256: string
  contentType: string
  fileName: string
  kind: 'image' | 'video'
}

export type RemakePlanShot = {
  index: number
  startFrame: number
  endFrame: number
  frames: number
  transition: 'cut' | 'dissolve' | 'fade' | 'wipe' | 'slide' | 'zoom'
  transitionFrames: number
  direction: 'left' | 'right' | 'up' | 'down'
  camera: 'follow' | 'fixed' | 'push' | 'pull' | 'left' | 'right' | 'up' | 'down'
  amount: number
  cameraLabel?: string
  color: string
  confidence: number
  ocrText: { frameTimeMs: number; text: string; confidence: number | null }[]
  ocrBlocked: string | null
  source: {
    kind: 'reference'
    referenceId: string
    assetId: string
    sourceVersionId: string
    sourceObjectVersion: string
    sha256: string
    startFrame: number
    endFrame: number
  }
  replacement: RemakePlanShotReplacement | null
  heading: string
  body: string
  hideText: boolean
  review: {
    status: 'pending' | 'approved' | 'flagged'
    note: string | null
    confirmedVersion: number | null
    confirmedShotDigest: string | null
    reviewedByUserId: string | null
    reviewedAt: string | null
  }
}

export type RemakePlanSummary = {
  planId: string
  referenceId: string
  name: string
  latestVersion: number
  analysisStatus: 'pending' | 'analyzing' | 'ready' | 'flagged' | 'failed' | 'cancelled'
  analysisGeneration: number
  activeAnalysisId: string | null
  analysis: RemakePlanAnalysis | null
  analysisError: { code: string; message: string } | null
  createdAt: string
  updatedAt: string
}

type RemakePlanVersionSummary = {
  version: number
  name: string
  snapshotDigest: string
  createdAt: string
}

type RemakePlanVersionDetail = RemakePlanVersionSummary & {
  snapshot: {
    format: 'optisensus.remake-plan@1'
    name: string
    referenceId: string
    sourceVersionId: string
    sourceObjectVersion: string
    sourceSha256: string
    width: number
    height: number
    fps: 30
    frames: number
    durationSeconds: number
    fontFamily: string
    audio: ReplicaAudio
    depth: { jobId: string; trackedFrames: number; cameraCompensated: boolean; applied: boolean } | null
    shots: RemakePlanShot[]
  }
}

export type RemakePlanRun = {
  runId: string
  planId: string
  version: number
  requestKey: string
  kind: 'preview' | 'export'
  engine: 'self' | 'internal-popost'
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted'
  attempt: number
  cancelRequested: boolean
  snapshotDigest: string
  planDigest: string
  outputVersionId: string | null
  outputSha256: string | null
  outputBytes: number | null
  fileName: string | null
  contentType: string | null
  manifest: Record<string, unknown>
  review: {
    referenceFrames: number
    outputFrames: number
    dubbing?: { analysis: unknown; scenes: unknown[] }
    audioSeconds: number
    audioMatch: number | null
    fileHash: string
    unreplacedShots: number[]
    replacedShots: number[]
    depthUsedShots: number[]
    flagged: number[]
    timing: { shot: number; activity: number; quiet: boolean; peakOffset?: number }[]
    voiceAudit: RemakePlanVoiceAudit | null
    notes: string[]
  } | null
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
  updatedAt: string
  playback?: { url: string; method: string; expiresAt: string; purpose: string; versionId: string }
}

export type RemakePlanDetail = {
  plan: RemakePlanSummary
  version: RemakePlanVersionDetail
  versions: RemakePlanVersionSummary[]
  runs: RemakePlanRun[]
}

export type RemakeDownloadGrant = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
  fileName: string
  sha256: string
  bytes: number
  contentType: string
}
