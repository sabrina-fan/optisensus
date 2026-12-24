export type StorageDriverErrorCode =
  | 'CACHE_INVALID'
  | 'CACHE_ACCESS_DENIED'
  | 'CACHE_DIGEST_MISMATCH'
  | 'CACHE_SIZE_MISMATCH'
  | 'CACHE_SPACE_INSUFFICIENT'
  | 'CACHE_SOURCE_FAILED'
  | 'CACHE_CANCELLED'

const STATUS: Readonly<Record<StorageDriverErrorCode, number>> = {
  CACHE_INVALID: 400,
  CACHE_ACCESS_DENIED: 403,
  CACHE_DIGEST_MISMATCH: 422,
  CACHE_SIZE_MISMATCH: 422,
  CACHE_SPACE_INSUFFICIENT: 507,
  CACHE_SOURCE_FAILED: 502,
  CACHE_CANCELLED: 499,
}

export class StorageDriverError extends Error {
  override readonly name = 'StorageDriverError'
  readonly code: StorageDriverErrorCode
  readonly status: number

  constructor(code: StorageDriverErrorCode, message?: string) {
    super(message ?? code)
    this.code = code
    this.status = STATUS[code]
  }
}

export function isSpaceError(error: unknown): boolean {
  if (error instanceof StorageDriverError && error.code === 'CACHE_SPACE_INSUFFICIENT') return true
  if (typeof error !== 'object' || error === null || !('code' in error)) return false
  return (
    (error as { readonly code?: unknown }).code === 'ENOSPC' ||
    (error as { readonly code?: unknown }).code === 'EDQUOT'
  )
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof StorageDriverError && error.code === 'CACHE_CANCELLED') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

export function driverError(error: unknown): StorageDriverError {
  if (error instanceof StorageDriverError) return error
  if (isSpaceError(error)) return new StorageDriverError('CACHE_SPACE_INSUFFICIENT')
  if (isAbortError(error)) return new StorageDriverError('CACHE_CANCELLED')
  return new StorageDriverError('CACHE_SOURCE_FAILED', error instanceof Error ? error.message : String(error))
}
