export type PromptErrorCode =
  | 'INVALID_PROMPT_INPUT'
  | 'INVALID_PROMPT_PARAMETERS'
  | 'PROMPT_WORKBENCH_FORBIDDEN'
  | 'PROMPT_SYSTEM_FORBIDDEN'
  | 'PROMPT_CATEGORY_CONFLICT'
  | 'PROMPT_CATEGORY_NOT_FOUND'
  | 'PROMPT_CATEGORY_VERSION_CONFLICT'
  | 'PROMPT_NOT_FOUND'
  | 'PROMPT_VERSION_CONFLICT'
  | 'PROMPT_REFERENCE_NOT_FOUND'
  | 'PROMPT_SYNC_CONFLICT'
  | 'PROMPT_SYNC_NOT_EXTERNAL'

export class PromptError extends Error {
  readonly code: PromptErrorCode

  constructor(code: PromptErrorCode, message: string) {
    super(message)
    this.name = 'PromptError'
    this.code = code
  }
}

export function failPrompt(code: PromptErrorCode, message: string): never {
  throw new PromptError(code, message)
}
