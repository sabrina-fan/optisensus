export type AuthErrorCode =
  | 'AUTH_UNAVAILABLE'
  | 'EMAIL_IN_USE'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_CURRENT_PASSWORD'
  | 'INVALID_INPUT'
  | 'INVALID_RESET_TOKEN'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'RESET_REQUEST_NOT_FOUND'
  | 'RESET_REQUEST_NOT_PENDING'
  | 'SESSION_REQUIRED'

const ERROR_STATUS: Readonly<Record<AuthErrorCode, number>> = {
  AUTH_UNAVAILABLE: 503,
  EMAIL_IN_USE: 409,
  INVALID_CREDENTIALS: 401,
  INVALID_CURRENT_PASSWORD: 400,
  INVALID_INPUT: 400,
  INVALID_RESET_TOKEN: 400,
  PASSWORD_CHANGE_REQUIRED: 403,
  RESET_REQUEST_NOT_FOUND: 404,
  RESET_REQUEST_NOT_PENDING: 409,
  SESSION_REQUIRED: 401,
}

export class AuthError extends Error {
  override readonly name = 'AuthError'
  readonly code: AuthErrorCode
  readonly status: number

  constructor(code: AuthErrorCode, message: string) {
    super(message)
    this.code = code
    this.status = ERROR_STATUS[code]
  }
}

export function fail(code: AuthErrorCode, message: string): never {
  throw new AuthError(code, message)
}

export type BetterAuthFailure = {
  code: string | undefined
  statusCode: number | undefined
}

export function betterAuthFailure(error: unknown): BetterAuthFailure | undefined {
  if (!(error instanceof Error) || error.name !== 'APIError') return undefined
  const candidate = error as Error & { body?: unknown; statusCode?: unknown }
  const body =
    typeof candidate.body === 'object' && candidate.body !== null
      ? (candidate.body as Record<string, unknown>)
      : {}
  return {
    code: typeof body.code === 'string' ? body.code : undefined,
    statusCode: typeof candidate.statusCode === 'number' ? candidate.statusCode : undefined,
  }
}
