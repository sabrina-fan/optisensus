export type RenderErrorCode =
  | 'INVALID_INPUT'
  | 'RENDER_APPROVAL_INVALID'
  | 'RENDER_RECIPE_INVALID'
  | 'RENDER_VERSION_MISMATCH'
  | 'RENDER_TEMPLATE_INVALID'
  | 'RENDER_LICENSE_BLOCKED'
  | 'RENDER_ENGINE_UNAVAILABLE'
  | 'RENDER_AST_REJECTED'
  | 'RENDER_PATH_FORBIDDEN'
  | 'RENDER_ENV_FORBIDDEN'
  | 'RENDER_NETWORK_FORBIDDEN'
  | 'RENDER_INPUT_TOO_LARGE'
  | 'RENDER_INPUT_MISMATCH'
  | 'RENDER_INPUT_TOO_SHORT'
  | 'RENDER_INPUT_CHANGED'
  | 'RENDER_FONT_FORBIDDEN'
  | 'RENDER_FONT_UNSUPPORTED'
  | 'RENDER_AUDIO_INVALID'
  | 'RENDER_OUTPUT_INVALID'
  | 'RENDER_FRAME_MISMATCH'
  | 'RENDER_TIMEOUT'
  | 'RENDER_DEPENDENCY_MISSING'
  | 'RENDER_FAILED'
  | 'RENDER_SANDBOX_UNAVAILABLE'

export const RENDER_ERROR_CODES = [
  'INVALID_INPUT',
  'RENDER_APPROVAL_INVALID',
  'RENDER_RECIPE_INVALID',
  'RENDER_VERSION_MISMATCH',
  'RENDER_TEMPLATE_INVALID',
  'RENDER_LICENSE_BLOCKED',
  'RENDER_ENGINE_UNAVAILABLE',
  'RENDER_AST_REJECTED',
  'RENDER_PATH_FORBIDDEN',
  'RENDER_ENV_FORBIDDEN',
  'RENDER_NETWORK_FORBIDDEN',
  'RENDER_INPUT_TOO_LARGE',
  'RENDER_INPUT_MISMATCH',
  'RENDER_INPUT_TOO_SHORT',
  'RENDER_INPUT_CHANGED',
  'RENDER_FONT_FORBIDDEN',
  'RENDER_FONT_UNSUPPORTED',
  'RENDER_AUDIO_INVALID',
  'RENDER_OUTPUT_INVALID',
  'RENDER_FRAME_MISMATCH',
  'RENDER_TIMEOUT',
  'RENDER_DEPENDENCY_MISSING',
  'RENDER_FAILED',
  'RENDER_SANDBOX_UNAVAILABLE',
] as const

const RENDER_ERROR_CODE_SET: ReadonlySet<string> = new Set(RENDER_ERROR_CODES)

export function isRenderErrorCode(value: unknown): value is RenderErrorCode {
  return typeof value === 'string' && RENDER_ERROR_CODE_SET.has(value)
}

const STATUS: Readonly<Record<RenderErrorCode, number>> = {
  INVALID_INPUT: 400,
  RENDER_APPROVAL_INVALID: 400,
  RENDER_RECIPE_INVALID: 400,
  RENDER_VERSION_MISMATCH: 400,
  RENDER_TEMPLATE_INVALID: 400,
  RENDER_LICENSE_BLOCKED: 403,
  RENDER_ENGINE_UNAVAILABLE: 422,
  RENDER_AST_REJECTED: 403,
  RENDER_PATH_FORBIDDEN: 403,
  RENDER_ENV_FORBIDDEN: 403,
  RENDER_NETWORK_FORBIDDEN: 403,
  RENDER_INPUT_TOO_LARGE: 413,
  RENDER_INPUT_MISMATCH: 422,
  RENDER_INPUT_TOO_SHORT: 422,
  RENDER_INPUT_CHANGED: 409,
  RENDER_FONT_FORBIDDEN: 403,
  RENDER_FONT_UNSUPPORTED: 422,
  RENDER_AUDIO_INVALID: 422,
  RENDER_OUTPUT_INVALID: 422,
  RENDER_FRAME_MISMATCH: 422,
  RENDER_TIMEOUT: 504,
  RENDER_DEPENDENCY_MISSING: 503,
  RENDER_FAILED: 422,
  RENDER_SANDBOX_UNAVAILABLE: 503,
}

export class RenderError extends Error {
  override readonly name = 'RenderError'
  readonly code: RenderErrorCode
  readonly status: number
  readonly detail: string | undefined

  constructor(code: RenderErrorCode, message: string, detail?: string) {
    super(message)
    this.code = code
    this.status = STATUS[code]
    this.detail = detail
  }
}

export function renderFail(code: RenderErrorCode, message: string, detail?: string): never {
  throw new RenderError(code, message, detail)
}

export function isRenderError(error: unknown): error is RenderError {
  return error instanceof RenderError
}

export function renderErrorView(error: RenderError): Record<string, unknown> {
  return {
    code: error.code,
    message: error.message,
    ...(error.detail === undefined ? {} : { detail: error.detail }),
  }
}
