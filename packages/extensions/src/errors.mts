export const EXTENSION_ERROR_CODES = [
  'EXTENSION_DEFINITION_INVALID',
  'EXTENSION_ALREADY_REGISTERED',
  'EXTENSION_NOT_FOUND',
  'EXTENSION_VERSION_NOT_FOUND',
  'EXTENSION_VERSION_INVALID',
  'EXTENSION_INCOMPATIBLE',
  'EXTENSION_FORBIDDEN',
  'EXTENSION_IO_MISMATCH',
  'EXTENSION_INPUT_INVALID',
  'EXTENSION_OUTPUT_INVALID',
  'EXTENSION_CANCELLED',
] as const

export type ExtensionErrorCode = (typeof EXTENSION_ERROR_CODES)[number]

export class ExtensionError extends Error {
  override readonly name = 'ExtensionError'
  readonly code: ExtensionErrorCode
  readonly details: Readonly<Record<string, unknown>>

  constructor(code: ExtensionErrorCode, message: string, details: Readonly<Record<string, unknown>> = {}) {
    super(message)
    this.code = code
    this.details = Object.freeze({ ...details })
  }
}
