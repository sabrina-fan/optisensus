export type AssistantErrorCode =
  | 'ASSISTANT_MEDIA_UNAVAILABLE'
  | 'ASSISTANT_PROTOCOL_UNSUPPORTED'
  | 'INVALID_ASSISTANT_INPUT'
  | 'ASSISTANT_WORKBENCH_FORBIDDEN'
  | 'ASSISTANT_GRANT_NOT_FOUND'
  | 'ASSISTANT_GRANT_REVOKED'
  | 'ASSISTANT_GRANT_VERSION_CONFLICT'
  | 'ASSISTANT_TOOL_UNAUTHORIZED'
  | 'ASSISTANT_TARGET_FORBIDDEN'
  | 'ASSISTANT_TOOL_ARGUMENTS_INVALID'
  | 'ASSISTANT_ILLEGAL_STRUCTURE'
  | 'ASSISTANT_CHANGE_NOT_FOUND'
  | 'ASSISTANT_CHANGE_STALE'
  | 'ASSISTANT_CHANGE_STATE_CONFLICT'
  | 'ASSISTANT_INVOCATION_FAILED'
  | 'ASSISTANT_MCP_INVALID_REQUEST'
  | 'ASSISTANT_MCP_TOKEN_MISSING'
  | 'ASSISTANT_MCP_TOKEN_INVALID'
  | 'ASSISTANT_MCP_GRANT_REVOKED'
  | 'ASSISTANT_MCP_METHOD_NOT_FOUND'

export class AssistantError extends Error {
  readonly code: AssistantErrorCode
  toolName?: string

  constructor(code: AssistantErrorCode, message: string) {
    super(message)
    this.name = 'AssistantError'
    this.code = code
  }
}

export function assistantFail(code: AssistantErrorCode, message: string): never {
  throw new AssistantError(code, message)
}
