export const DEPTH_LIMITS = {
  maxFrames: 5400,
  minSegmentFrames: 2,
  maxSegmentFrames: 1000,
  maxFrameIntervalMs: 60000,
  maxSegmentOverlapFrames: 64,
  maxCameraKeys: 1000,
  maxArtifactBytes: 64 * 1024 * 1024,
  previewEdge: 256,
} as const

const DEPTH_TRIGGERS = ['canvas', 'remake'] as const
export type DepthTrigger = (typeof DEPTH_TRIGGERS)[number]

const DEPTH_JOB_STATUSES = ['pending', 'succeeded', 'failed', 'cancelled', 'timed_out'] as const
export type DepthJobStatus = (typeof DEPTH_JOB_STATUSES)[number]

export type DepthSample = {
  readonly assetVersionId: string
  readonly digest: string
  readonly mediaType: string
}

export type DepthFrame = {
  readonly index: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly depth: readonly number[]
}

export type DepthReceipt = {
  readonly sample: DepthSample
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly dimensions: DepthDimensions
  readonly frames: readonly DepthFrame[]
  readonly reorderedFrames: number
}

export type DepthDimensions = {
  readonly width: number
  readonly height: number
}

export type DepthSegmentPlan = {
  readonly index: number
  readonly startFrame: number
  readonly endFrame: number
  readonly frameCount: number
  readonly overlapsPrevious: boolean
}

export type DepthSourceFrame = {
  readonly sourceFrameIndex: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly depth: readonly number[]
}

type DepthSeamSummary = {
  readonly segmentCount: number
  readonly boundaryCount: number
  readonly overlapFrames: number
  readonly fusedFrames: number
}

export type DepthAssembly = {
  readonly frames: readonly DepthSourceFrame[]
  readonly dimensions: DepthDimensions
  readonly reorderedFrames: number
  readonly seam: DepthSeamSummary
}

export type DepthCameraKey = {
  readonly frame: number
  readonly dx: number
  readonly dy: number
}

export type DepthTrajectoryKey = {
  readonly frameIndex: number
  readonly dx: number
  readonly dy: number
  readonly weight: number
  readonly angle: number
}

export type DepthTrajectory = {
  readonly algorithm: 'depth-centroid-v1' | 'depth-lk-v1'
  readonly sourceFrameCount: number
  readonly trackedFrames: number
  readonly frameIntervalMs: number
  readonly cameraCompensated: boolean
  readonly keys: readonly DepthTrajectoryKey[]
}

export type DepthVideoArtifact = {
  readonly contentType: 'video/x-msvideo'
  readonly data: Buffer
  readonly bytes: number
  readonly sha256: string
  readonly width: number
  readonly height: number
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly durationMs: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
}

export type DepthJobResult = {
  readonly videoDepth?: {
    timeline: import('../depth-timeline.ts').WorkTimeline
    artifact: { platformVersionId: string; digest: string; mediaType: string; byteSize: number }
    inverted: boolean
    shots: { start: number; end: number; tracked: number }[]
    precision: 'relative-gray8'
  }
  readonly source: DepthSample
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly dimensions: DepthDimensions
  readonly segmentCount: number
  readonly reorderedFrames: number
  readonly seam: DepthSeamSummary
  readonly trajectory: DepthTrajectory
  readonly depthVideo: {
    readonly contentType: string
    readonly bytes: number
    readonly sha256: string
    readonly width: number
    readonly height: number
    readonly frameCount: number
    readonly frameIntervalMs: number
    readonly durationMs: number
  }
}
