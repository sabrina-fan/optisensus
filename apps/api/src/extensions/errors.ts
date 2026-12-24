import { ExtensionError, type ExtensionErrorCode } from '@optisensus/extensions'
import { AccessError } from '../access-policy.ts'

const STATUS_BY_CODE: Readonly<Record<ExtensionErrorCode, number>> = {
  EXTENSION_DEFINITION_INVALID: 400,
  EXTENSION_ALREADY_REGISTERED: 409,
  EXTENSION_NOT_FOUND: 404,
  EXTENSION_VERSION_NOT_FOUND: 404,
  EXTENSION_VERSION_INVALID: 400,
  EXTENSION_INCOMPATIBLE: 409,
  EXTENSION_FORBIDDEN: 403,
  EXTENSION_IO_MISMATCH: 400,
  EXTENSION_INPUT_INVALID: 400,
  EXTENSION_OUTPUT_INVALID: 500,
  EXTENSION_CANCELLED: 409,
}

export function mapExtensionError(error: unknown): unknown {
  if (!(error instanceof ExtensionError)) return error
  return new AccessError(
    error.code,
    error.message,
    STATUS_BY_CODE[error.code] ?? 500,
    error.code.toLowerCase(),
  )
}
