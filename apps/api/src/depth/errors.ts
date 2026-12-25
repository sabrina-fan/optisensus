type DepthErrorCode =
  | 'INVALID_DEPTH_REQUEST'
  | 'DEPTH_PARAMETERS_RESERVED'
  | 'DEPTH_TRACK_REQUIRED'
  | 'DEPTH_SOURCE_MISMATCH'
  | 'DEPTH_CANVAS_NOT_FOUND'
  | 'DEPTH_CANVAS_INVALID'
  | 'DEPTH_WORKBENCH_FORBIDDEN'
  | 'DEPTH_OUTPUT_INVALID'
  | 'DEPTH_SAMPLE_MISMATCH'
  | 'DEPTH_FRAMES_MISSING'
  | 'DEPTH_FRAME_DUPLICATE'
  | 'DEPTH_FRAME_INDEX_INVALID'
  | 'DEPTH_FRAME_TIME_INVALID'
  | 'DEPTH_FRAME_DIMENSIONS_INVALID'
  | 'DEPTH_FRAME_VALUES_INVALID'
  | 'DEPTH_SEAM_INVALID'
  | 'DEPTH_TRAJECTORY_INCOMPLETE'
  | 'DEPTH_ARTIFACT_RENDER_FAILED'

export class DepthDomainError extends Error {
  readonly code: DepthErrorCode
  readonly status: number
  readonly reason: string

  constructor(code: DepthErrorCode, message: string, status = 422, reason = code.toLowerCase()) {
    super(message)
    this.name = 'DepthDomainError'
    this.code = code
    this.status = status
    this.reason = reason
  }
}

export function depthFail(code: DepthErrorCode, message: string, status = 422): never {
  throw new DepthDomainError(code, message, status)
}
