export type ImageWorkflowErrorCode =
  | 'INVALID_IMAGE_WORKFLOW_INPUT'
  | 'IMAGE_WORKFLOW_WORKBENCH_FORBIDDEN'
  | 'IMAGE_WORKFLOW_TEMPLATE_INVALID'
  | 'IMAGE_WORKFLOW_CONFIG_INVALID'
  | 'IMAGE_WORKFLOW_CANVAS_NOT_FOUND'
  | 'IMAGE_WORKFLOW_NODE_NOT_FOUND'
  | 'IMAGE_WORKFLOW_NODE_NOT_CONFIG'
  | 'IMAGE_WORKFLOW_BINDING_NOT_FOUND'
  | 'IMAGE_WORKFLOW_RUN_NOT_FOUND'
  | 'IMAGE_WORKFLOW_ITEM_NOT_FOUND'
  | 'IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE'
  | 'IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID'
  | 'IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT'

export class ImageWorkflowError extends Error {
  readonly code: ImageWorkflowErrorCode

  constructor(code: ImageWorkflowErrorCode, message: string) {
    super(message)
    this.name = 'ImageWorkflowError'
    this.code = code
  }
}

export function fail(code: ImageWorkflowErrorCode, message: string): never {
  throw new ImageWorkflowError(code, message)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function exactRecord(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  code: ImageWorkflowErrorCode,
  message: string,
): Record<string, unknown> {
  if (!isRecord(value)) fail(code, message)
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) fail(code, message)
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(code, message)
  }
  return value
}

export function validText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max
}

export function hasDisallowedControl(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0
    if (codePoint === 0x7f) return true
    if (codePoint < 0x20 && codePoint !== 0x09 && codePoint !== 0x0a) return true
  }
  return false
}
