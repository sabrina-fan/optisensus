import { createHash, randomBytes } from 'node:crypto'
import type { AssistantScope } from './canvas-assistant/index.js'
import { AssistantError } from './canvas-assistant/index.js'

export type AssistantRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type AssistantHttpScope = AssistantScope & { workbench: 'ic'; role: string; canWrite: boolean }

const assistantFailureByCode: Readonly<Record<string, { status: number; message: string }>> = {
  ASSISTANT_MEDIA_UNAVAILABLE: { status: 503, message: '媒体许可、核价或运行依赖未就绪' },
  ASSISTANT_PROTOCOL_UNSUPPORTED: { status: 400, message: '不支持所选工具协议' },
  INVALID_ASSISTANT_INPUT: { status: 400, message: '请求参数不合法' },
  ASSISTANT_WORKBENCH_FORBIDDEN: { status: 403, message: '画布助手仅属于 IC 工作台' },
  ASSISTANT_GRANT_NOT_FOUND: { status: 404, message: '画布助手授权不存在或无权访问' },
  ASSISTANT_GRANT_REVOKED: { status: 403, message: '画布助手授权已撤销' },
  ASSISTANT_GRANT_VERSION_CONFLICT: { status: 409, message: '画布助手授权版本已变化' },
  ASSISTANT_TOOL_UNAUTHORIZED: { status: 403, message: '工具未授权' },
  ASSISTANT_TARGET_FORBIDDEN: { status: 403, message: '目标节点不在授权范围' },
  ASSISTANT_TOOL_ARGUMENTS_INVALID: { status: 400, message: '工具参数不合法' },
  ASSISTANT_ILLEGAL_STRUCTURE: { status: 400, message: '画布结构不合法' },
  ASSISTANT_CHANGE_NOT_FOUND: { status: 404, message: '画布变更不存在或无权访问' },
  ASSISTANT_CHANGE_STALE: { status: 409, message: '画布版本已变化' },
  ASSISTANT_CHANGE_STATE_CONFLICT: { status: 409, message: '画布变更状态已变化' },
  ASSISTANT_INVOCATION_FAILED: { status: 422, message: '模型调用未成功' },
}

export function assistantToken(): { token: string; tokenHash: string } {
  const token = `mcp_${randomBytes(32).toString('base64url')}`
  return { token, tokenHash: hashAssistantToken(token) }
}

export function hashAssistantToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function assistantScopeOf(scope: AssistantHttpScope): AssistantScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    userId: scope.userId,
  }
}

export function assistantScopeFromGrant(grant: {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  userId: string
}): AssistantScope {
  return {
    workspaceId: grant.workspaceId,
    ownerNamespace: grant.ownerNamespace,
    workbench: grant.workbench,
    userId: grant.userId,
  }
}

export function auditFieldsOf(error: unknown): { code: string; message: string; toolName?: string } {
  if (error instanceof AssistantError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.toolName === undefined ? {} : { toolName: error.toolName }),
    }
  }
  return { code: 'INTERNAL_ERROR', message: '服务暂时无法处理请求' }
}

export function assistantFailure(error: AssistantError): { status: number; code: string; message: string } {
  const failure = assistantFailureByCode[error.code] ?? { status: 500, message: error.message }
  return {
    status: failure.status,
    code: error.code,
    message:
      error.code === 'ASSISTANT_INVOCATION_FAILED' || error.code === 'ASSISTANT_PROTOCOL_UNSUPPORTED'
        ? error.message
        : failure.message,
  }
}
