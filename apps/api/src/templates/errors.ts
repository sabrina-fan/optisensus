export type TemplateErrorCode =
  | 'INVALID_TEMPLATE_INPUT'
  | 'INVALID_TEMPLATE_SNAPSHOT'
  | 'TEMPLATE_KIND_MISMATCH'
  | 'TEMPLATE_NAME_CONFLICT'
  | 'TEMPLATE_NOT_FOUND'
  | 'TEMPLATE_RETIRED'
  | 'TEMPLATE_VERSION_CONFLICT'
  | 'TEMPLATE_VERSION_NOT_FOUND'

export class TemplateError extends Error {
  readonly code: TemplateErrorCode

  constructor(code: TemplateErrorCode, message: string) {
    super(message)
    this.name = 'TemplateError'
    this.code = code
  }
}
