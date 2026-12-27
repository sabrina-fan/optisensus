export type PopostEngineId = 'self' | 'internal-popost'
type PopostFormat = 'video' | 'graphic'
export type PopostRenderKind = 'preview' | 'render'
export type PopostRenderStatus = 'pending' | 'succeeded' | 'failed'

export type PopostVoice = {
  enabled: boolean
  voice: string | null
  profileKey: string | null
  parameters: Record<string, unknown>
}

export type PopostScene = {
  heading: string
  body: string
  narration: string | null
  seconds: number
  visualVersionId: string | null
  audioVersionId: string | null
}

export type DubSettings = {
  mode: 'compatible' | 'separate'
  scene: 'Audio' | 'Music' | 'Narrate' | 'Drama' | 'Game'
  align: boolean
  vadProfile: string | null
  separationProfile: string | null
}
export type PopostDub = DubSettings & { sourceVersionId: string; volume: number }

export type PopostSpec = {
  dub?: PopostDub
  format: PopostFormat
  width: number
  height: number
  fps: 30
  style: 'dissolve' | 'signal'
  fontFamily: string
  script: string | null
  voice: PopostVoice
  scenes: PopostScene[]
}

export type PopostEngine = {
  engine: PopostEngineId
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

export type PopostProject = {
  popostId: string
  name: string
  latestVersion: number
  createdAt: string
  updatedAt: string
}

export type PopostVersionSummary = {
  version: number
  name: string
  snapshotDigest: string
  createdAt: string
}

export type PopostVersion = PopostVersionSummary & { spec: PopostSpec }

export type PopostPlayback = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

type PopostFontCheck = {
  requested: string
  rendered: string[]
  matched: boolean
  fallback: boolean
  approved: boolean
  license: string
}

type PopostManifestScene = {
  dub?: unknown
  id: string
  index: number
  heading: string
  body: string
  narration: string | null
  seconds: number
  frames: number
  voiceSource: string
  audio: Record<string, unknown> | null
  visual: Record<string, unknown> | null
  font: PopostFontCheck
}

export type PopostRenderManifest = Record<string, unknown> & {
  format?: string
  kind?: string
  engine?: string
  name?: string
  snapshotDigest?: string
  planDigest?: string
  frames?: number
  durationSeconds?: number
  width?: number
  height?: number
  fps?: number
  scenes?: PopostManifestScene[]
  fonts?: PopostFontCheck[]
  versions?: Record<string, string>
  tool?: { licenseNotice?: string; internalUseOnly?: boolean }
  license?: Record<string, unknown>
  sandbox?: Record<string, unknown>
  checks?: Record<string, boolean>
  output?: Record<string, unknown>
}

export type PopostRender = {
  renderId: string
  popostId: string
  version: number
  requestKey: string
  kind: PopostRenderKind
  engine: PopostEngineId
  status: PopostRenderStatus
  attempt: number
  snapshotDigest: string
  planDigest: string
  outputVersionId: string | null
  outputSha256: string | null
  outputBytes: number | null
  fileName: string | null
  contentType: string | null
  manifest: PopostRenderManifest
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
  updatedAt: string
  playback?: PopostPlayback
}

export type PopostDetail = {
  project: PopostProject
  version: PopostVersion
  versions: PopostVersionSummary[]
  renders: PopostRender[]
}

export type PopostCreateResult = PopostDetail & { reused: boolean }
export type PopostRenderResult = { reused: boolean; render: PopostRender }

export type PopostDownloadGrant = {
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

export type PopostDraft = { name: string; spec: PopostSpec }
