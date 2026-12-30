export type CanvasErrorCode =
  | 'INVALID_CANVAS_INPUT'
  | 'CANVAS_WORKBENCH_FORBIDDEN'
  | 'INVALID_CANVAS_DOCUMENT'
  | 'INVALID_CANVAS_PACKAGE'
  | 'CANVAS_PROJECT_NOT_FOUND'
  | 'CANVAS_VERSION_CONFLICT'
  | 'CANVAS_CLIPBOARD_SELECTION_INVALID'
  | 'CANVAS_CLIPBOARD_UNAVAILABLE'
  | 'CANVAS_CLIPBOARD_EXPIRED'
  | 'CANVAS_CLIPBOARD_REVOKED'
  | 'CANVAS_CLIPBOARD_SOURCE_UNAVAILABLE'
  | 'CANVAS_CLIPBOARD_IDEMPOTENCY_CONFLICT'
  | 'CANVAS_CLIPBOARD_ASSET_CONFLICT'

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
