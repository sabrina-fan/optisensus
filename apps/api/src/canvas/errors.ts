export type CanvasErrorCode =
  | 'INVALID_CANVAS_INPUT'
  | 'CANVAS_WORKBENCH_FORBIDDEN'
  | 'INVALID_CANVAS_DOCUMENT'
  | 'INVALID_CANVAS_PACKAGE'
  | 'CANVAS_PROJECT_NOT_FOUND'
  | 'CANVAS_VERSION_CONFLICT'

export class CanvasError extends Error {
  readonly code: CanvasErrorCode

  constructor(code: CanvasErrorCode, message: string) {
    super(message)
    this.name = 'CanvasError'
    this.code = code
  }
}

export function fail(code: CanvasErrorCode, message: string): never {
  throw new CanvasError(code, message)
}
