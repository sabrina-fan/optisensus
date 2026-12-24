export type LibraryErrorCode =
  | 'INVALID_LIBRARY_INPUT'
  | 'LIBRARY_WORKBENCH_FORBIDDEN'
  | 'LIBRARY_FILE_HIDDEN'
  | 'LIBRARY_FILE_UNSUPPORTED'
  | 'LIBRARY_FILE_TOO_LARGE'
  | 'LIBRARY_DIGEST_MISMATCH'
  | 'LIBRARY_ITEM_NOT_FOUND'
  | 'LIBRARY_ITEM_CONFLICT'
  | 'LIBRARY_JOB_NOT_FOUND'
  | 'LIBRARY_RESERVATION_EXPIRED'
  | 'LIBRARY_JOB_STATE_CONFLICT'
  | 'LIBRARY_UPLOAD_FAILED'

export class LibraryError extends Error {
  override readonly name = 'LibraryError'
  readonly code: LibraryErrorCode

  constructor(code: LibraryErrorCode, message: string) {
    super(message)
    this.code = code
  }
}
