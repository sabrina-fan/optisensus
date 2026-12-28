export type JmFinalCompositionSource = {
  index: number
  versionId: string
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  hasAudio: boolean
}

export type JmFinalCompositionStaleSegment = {
  index: number
  composedVersionId: string
  composedVersionNumber: number
  activeVersionId: string | null
  activeVersionNumber: number | null
}

export type JmFinalCompositionView = {
  compositionId: string
  versionNumber: number
  status: 'current' | 'historical'
  statusLabel: string
  isCurrent: boolean
  historicalReason: 'segment_changed' | 'superseded' | null
  historicalReasonLabel: string | null
  staleSegments: JmFinalCompositionStaleSegment[]
  sourceSegments: JmFinalCompositionSource[]
  output: {
    fileName: string
    contentType: string
    byteSize: number
    sha256: string
    versionId: string
    durationSeconds: number
    width: number
    height: number
    fps: number
    frameCount: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  asset: { assetId: string; linkId: string; name: string; category: string; purpose: string }
  archive: {
    archiveId: string
    itemId: string
    archiveKey: string
    archiveDate: string
    status: string
    manifestSha256: string
  }
  license: {
    provider: string
    watermarkMode?: 'preserve'
    materialAuthorized?: true
    officialWatermarkFree: boolean
    watermarkErase: boolean
    confirmedAt: string
  }
  createdAt: string
}

export type JmFinalCompositionPolicy = {
  composition: {
    width: number
    height: number
    fps: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  billing: { submitsToJimeng: boolean; consumesCredits: boolean; note: string }
  license: {
    provider: string
    preserveOriginalAllowed?: boolean
    officialWatermarkFreeRequired: boolean
    watermarkEraseDefault: boolean
    watermarkEraseEnabled: boolean
    note: string
  }
  limitations: string[]
}

export type JmFinalCompositionBlocker = {
  segmentIndex: number | null
  code: string
  message: string
}

export type JmFinalCompositionSegmentView = {
  index: number
  activeVersionId: string | null
  versionNumber: number | null
  state: string
  fileName: string | null
  sha256: string | null
  byteSize: number | null
}

export type JmFinalCompositionsState = {
  policy: JmFinalCompositionPolicy
  taskId: string
  taskStatus: 'draft' | 'reviewing' | 'review' | 'complete'
  ready: boolean
  blockers: JmFinalCompositionBlocker[]
  segments: JmFinalCompositionSegmentView[]
  currentCompositionId: string | null
  compositions: JmFinalCompositionView[]
}

export type JmFinalComposeResult = {
  composition: JmFinalCompositionView
  state: JmFinalCompositionsState
}

export type JmFinalComposeInput = {
  expectedVersion: number
  watermarkErase: false
} & (
  | { licenseAuthorized: true }
  | { licenseAuthorized: false; watermarkMode: 'preserve'; materialAuthorized: true }
)
