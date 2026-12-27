export type HypitDiagnosticCode =
  | 'CLI_ERROR'
  | 'SOURCE_UNAUTHORIZED'
  | 'SOURCE_CREDENTIALS'
  | 'SOURCE_PATH'
  | 'SOURCE_TOO_LARGE'
  | 'SOURCE_TYPE'
  | 'SOURCE_REDIRECT'
  | 'SOURCE_FETCH_FAILED'
  | 'SOURCE_TIMEOUT'
  | 'DEPENDENCY_MISSING'
  | 'PROCESS_FAILED'
  | 'PROCESS_TIMEOUT'
  | 'MEDIA_INVALID'
  | 'MEDIA_OUT_OF_RANGE'
  | 'MEDIA_TIMEOUT'
  | 'SVML_INVALID'
  | 'SVML_ASSET_MISSING'
  | 'SVML_UNSUPPORTED'
  | 'SVML_BUILD_FAILED'
  | 'RENDER_CANCELLED'
  | 'RENDER_TIMEOUT'
  | 'RENDER_FAILED'

export type HypitDiagnostic = {
  code: HypitDiagnosticCode
  message: string
  detail?: string
}

export type HypitFailure = {
  ok: false
  diagnostic: HypitDiagnostic
}

export type HypitResult<T extends object> = ({ ok: true } & T) | HypitFailure

class HypitError extends Error {
  override readonly name = 'HypitError'
  readonly code: HypitDiagnosticCode
  readonly detail: string | undefined

  constructor(code: HypitDiagnosticCode, message: string, detail?: string) {
    super(message)
    this.code = code
    this.detail = detail
  }
}

export function fail(code: HypitDiagnosticCode, message: string, detail?: string): never {
  throw new HypitError(code, message, detail)
}

export function diagnosticOf(error: unknown): HypitDiagnostic {
  if (error instanceof HypitError) {
    return error.detail === undefined
      ? { code: error.code, message: error.message }
      : { code: error.code, message: error.message, detail: error.detail }
  }
  const message = error instanceof Error ? error.message : String(error)
  return { code: 'PROCESS_FAILED', message: 'Hypit 操作失败', detail: message }
}

export function checkInterrupted(signal?: AbortSignal) {
  if (signal?.aborted) fail('RENDER_CANCELLED', '构建已中止')
}
