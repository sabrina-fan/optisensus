import type { WorkspaceRole } from '../access-policy.js'

export type PopostFormat = 'video' | 'graphic'
export type PopostStyle = 'dissolve' | 'signal'
export type PopostEngineId = 'self' | 'internal-popost'
export type PopostRenderKind = 'preview' | 'render'
export type PopostRenderStatus = 'pending' | 'succeeded' | 'failed'

type PopostScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  projectId: string
}

export type PopostOwnerScope = PopostScope & { ownerUserId: string }

export type PopostHttpScope = PopostScope & {
  userId: string
  role: WorkspaceRole
  canWrite: boolean
}

export type PopostRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type PopostVoiceSettings = {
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
  scene: 'Audio' | 'Music' | 'Drama' | 'Game' | 'Narrate'
  align: boolean
  vadProfile: string | null
  separationProfile: string | null
}

export type PopostSpec = {
  dub?: DubSettings & { sourceVersionId: string; volume: number }
  format: PopostFormat
  width: number
  height: number
  fps: 30
  style: PopostStyle
  fontFamily: string
  script: string | null
  voice: PopostVoiceSettings
  scenes: PopostScene[]
}

export type PopostSnapshot = {
  format: 'optisensus.popost@1'
  name: string
  spec: PopostSpec
}

export type PopostProjectRecord = {
  id: string
  scope: PopostOwnerScope
  requestKey: string
  requestHash: string
  name: string
  latestVersion: number
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type PopostVersionRecord = {
  id: string
  scope: PopostOwnerScope
  popostId: string
  version: number
  name: string
  snapshot: PopostSnapshot
  snapshotDigest: string
  createdByUserId: string
  createdAt: string
}

export type PopostRenderRecord = {
  id: string
  scope: PopostOwnerScope
  popostId: string
  version: number
  requestKey: string
  requestHash: string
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
  manifest: Record<string, unknown>
  errorCode: string | null
  errorMessage: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}
