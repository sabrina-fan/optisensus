export type BookErrorCode =
  | 'INVALID_BOOK_INPUT'
  | 'BOOK_WORKBENCH_FORBIDDEN'
  | 'BOOK_NOT_FOUND'
  | 'BOOK_VERSION_CONFLICT'
  | 'BOOK_PDF_FILE_INVALID'
  | 'BOOK_PDF_ENCRYPTED'
  | 'BOOK_PDF_CORRUPT'
  | 'BOOK_PDF_UNSUPPORTED'
  | 'BOOK_PDF_PAGE_COUNT_INVALID'
  | 'BOOK_PAGE_BAD'
  | 'BOOK_PAGE_OUT_OF_RANGE'
  | 'BOOK_PAGE_DIRECTION_MISMATCH'
  | 'BOOK_SOURCE_VERSION_MISMATCH'
  | 'BOOK_SOURCE_UNAVAILABLE'
  | 'BOOK_SOURCE_REGISTRATION_FAILED'
  | 'BOOK_IMPORT_FAILED'

export class BookError extends Error {
  override readonly name = 'BookError'
  readonly code: BookErrorCode

  constructor(code: BookErrorCode, message: string) {
    super(message)
    this.code = code
  }
}
