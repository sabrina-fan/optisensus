export type RemakeWorkspaceOption = {
  id: string
  name: string
  role: string
  canWrite: boolean
}

export type RemakeProjectOption = {
  id: string
  name: string
  updatedAt: string
  canWrite: boolean
}

export type RemakeProbe = {
  assetVersionId: string
  sourceObjectVersion: string
  width: number
  height: number
  codedWidth: number
  codedHeight: number
  rotation: number
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameRateNumerator: number
  frameRateDenominator: number
  endConfirmed: boolean
  endReason?: string
  hasAudio: boolean
  videoCodec: string
  audioCodec?: string
  formatName: string
}

export type RemakeReference = {
  id: string
  assetId: string
  sourceVersionId: string
  sourceObjectVersion: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  durationSeconds: string | null
  probe: RemakeProbe
  createdAt: string
}

export type RemakePoint = {
  pts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
}

export type RemakeBasis = {
  sourceVersionId: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceByteSize: number
  sourceWidth: number
  sourceHeight: number
  requestedSeconds: string
  pointSeconds: string
  durationSeconds: string
  frameDurationSeconds: string
  selection: {
    strategy: 'timestamp'
    point: RemakePoint
  }
  actual: RemakePoint
  actualSeconds: string
  output: {
    contentType: string
    sha256: string
    byteSize: number
    objectVersion: string
    width: number
    height: number
  }
}

export type RemakeFrameError = {
  code: string
  message: string
  reason?: string
}

export type RemakeFrame = {
  id: string
  referenceId: string
  requestKey: string
  status: 'pending' | 'ready' | 'rejected'
  requestedSeconds: string
  pointSeconds: string | null
  durationSeconds: string | null
  selection: unknown
  taskId: string
  intentKey: string
  taskStatus: string
  executionId: string | null
  usageId: string | null
  error: RemakeFrameError | null
  basis: RemakeBasis | null
  createdAt: string
  updatedAt: string
  verifiedAt: string | null
}

export type RemakeFailure = {
  status: number
  code: string
  message: string
  reason?: string
}

export type RemakeResult<T> = { ok: true; status: number; value: T } | { ok: false; error: RemakeFailure }

export type RemakeProjects = {
  canWrite: boolean
  projects: RemakeProjectOption[]
}

export type RemakeImportOutcome = {
  reference: RemakeReference
  replayed: boolean
}
