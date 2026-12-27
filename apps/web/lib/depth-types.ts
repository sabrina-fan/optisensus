export type DepthTrigger = 'canvas' | 'remake'

export type DepthJobStatus = 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out'

export type DepthSource = {
  assetId: string
  versionId: string
  sha256: string
  mediaType: string
}

export type DepthCameraMotion = {
  frame: number
  dx: number
  dy: number
}

export type DepthJobInvocation = {
  segmentIndex: number
  startFrame: number
  endFrame: number
  frameCount: number
  status: string
  invocationId?: string
  errorCode?: string
  errorMessage?: string
  cancelErrorCode?: string
}

export type DepthJobError = {
  code: string
  message: string
  reason?: string
  status?: number
}

export type DepthTrajectoryKey = {
  frameIndex: number
  dx: number
  dy: number
  weight: number
  angle: number
}

export type DepthTrajectory = {
  algorithm: 'depth-centroid-v1' | 'depth-lk-v1'
  sourceFrameCount: number
  trackedFrames: number
  frameIntervalMs: number
  cameraCompensated: boolean
  keys: DepthTrajectoryKey[]
}

export type DepthSeam = {
  segmentCount: number
  boundaryCount: number
  overlapFrames: number
  fusedFrames: number
}

export type DepthVideoInfo = {
  contentType: 'video/x-msvideo'
  bytes: number
  sha256: string
  width: number
  height: number
  frameCount: number
  frameIntervalMs: number
  durationMs: number
}

export type DepthJobResult = {
  source: {
    assetVersionId: string
    digest: string
    mediaType: string
  }
  frameCount: number
  frameIntervalMs: number
  dimensions: { width: number; height: number }
  segmentCount: number
  reorderedFrames: number
  seam: DepthSeam
  trajectory: DepthTrajectory
  depthVideo: DepthVideoInfo
}

export type DepthWriteback =
  | { status: 'written'; canvasId: string; canvasVersion: number; previousVersion: number }
  | { status: 'not_applicable'; reason: string }

export type DepthJob = {
  id: string
  trigger: DepthTrigger
  status: DepthJobStatus
  purpose: string
  profileKey: string
  projectId: string
  source: DepthSource
  canvasId: string | null
  sourceNodeId: string | null
  canvasBaseVersion: number | null
  referenceId: string | null
  frameCount: number
  frameIntervalMs: number
  segmentFrameLimit: number
  segmentOverlapFrames: number
  segmentCount: number
  includeMotionTrack: boolean
  parameters: Record<string, unknown>
  cameraMotion: DepthCameraMotion[]
  invocations: DepthJobInvocation[]
  result: DepthJobResult | null
  error: DepthJobError | null
  writeback: unknown
  createdAt: string
  updatedAt: string
  deadlineAt: string
  submittedAt: string | null
  completedAt: string | null
  cancelRequestedAt: string | null
  videoAvailable: boolean
}

export type DepthFailure = {
  status: number
  code: string
  message: string
  reason?: string
}

export type DepthResult<T> = { ok: true; status: number; value: T } | { ok: false; error: DepthFailure }

type DepthSubmitBase = {
  expectedModel?: { modelId: string; configVersion: number }
  idempotencyKey: string
  profileKey: string
  assetId: string
  versionId: string
  frameCount: number
  frameIntervalMs: number
  parameters: Record<string, unknown>
  includeMotionTrack: true
  segmentFrameLimit: number
  segmentOverlapFrames: number
  cameraMotion?: DepthCameraMotion[]
}

export type CanvasDepthSubmit = DepthSubmitBase & {
  trigger: 'canvas'
  canvasId: string
  sourceNodeId: string
  expectedVersion: number
}

export type RemakeDepthSubmit = DepthSubmitBase & {
  trigger: 'remake'
  referenceId: string
}

export type DepthSubmitInput = CanvasDepthSubmit | RemakeDepthSubmit

export type DepthSubmitOutcome = {
  job: DepthJob
  replayed: boolean
}

export type DepthVideoDownload = {
  blob: Blob
  bytes: Uint8Array
  contentType: 'video/x-msvideo'
  fileName: string
  frames: number
  intervalMs: number
  sha256: string
}
