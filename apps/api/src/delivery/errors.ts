export type DeliveryErrorCode =
  | 'INVALID_DELIVERY_INPUT'
  | 'DELIVERY_LOCAL_PATH_FORBIDDEN'
  | 'DELIVERY_KIND_MISMATCH'
  | 'DELIVERY_DIGEST_MISMATCH'
  | 'DELIVERY_ARCHIVE_NOT_FOUND'
  | 'DELIVERY_ITEM_NOT_FOUND'
  | 'DELIVERY_GRANT_NOT_FOUND'
  | 'DELIVERY_ARCHIVE_CONFLICT'
  | 'DELIVERY_ARCHIVE_INCOMPLETE'
  | 'DELIVERY_GRANT_ACTIVE'
  | 'DELIVERY_STATE_INCONSISTENT'

export class DeliveryError extends Error {
  override readonly name = 'DeliveryError'
  readonly code: DeliveryErrorCode

  constructor(code: DeliveryErrorCode, message: string) {
    super(message)
    this.code = code
  }
}
