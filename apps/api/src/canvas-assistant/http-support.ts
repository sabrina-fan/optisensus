import type { AccessGuard } from '../access-guard.js'
import { assistantFailure } from '../canvas-assistant-http.js'
import { AssistantError } from './errors.js'
import { CanvasError } from '../canvas/index.js'
import type { CanvasScope } from '../canvas/index.js'
import type { AssistantHttpScope } from '../canvas-assistant-http.js'
export const canvasFailureByCode: Readonly<Record<string, { status: number; message: string }>> = {
  INVALID_CANVAS_INPUT: { status: 400, message: '请求参数不合法' },
  CANVAS_WORKBENCH_FORBIDDEN: { status: 403, message: '画布仅属于 IC 工作台' },
  INVALID_CANVAS_DOCUMENT: { status: 400, message: '画布文档不合法' },
  INVALID_CANVAS_PACKAGE: { status: 400, message: '画布包不合法' },
  CANVAS_PROJECT_NOT_FOUND: { status: 404, message: '画布项目不存在或无权访问' },
  CANVAS_VERSION_CONFLICT: { status: 412, message: '画布项目版本已变化' },
}

export function canvasScopeOf(scope: AssistantHttpScope): CanvasScope {
  return { workspaceId: scope.workspaceId, workbench: 'ic', ownerNamespace: scope.ownerNamespace }
}

export function denyAssistantError(
  guard: AccessGuard,
  action: string,
  scope: AssistantHttpScope,
  error: unknown,
): never {
  if (error instanceof AssistantError) {
    const failure = assistantFailure(error)
    return guard.deny(
      action,
      'assistant_rule',
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        code: failure.code,
      },
      { code: failure.code, message: failure.message, status: failure.status },
    )
  }
  if (error instanceof CanvasError) {
    const failure = canvasFailureByCode[error.code] ?? { status: 400, message: '画布操作失败' }
    return guard.deny(
      action,
      'canvas_rule',
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        code: error.code,
      },
      { code: error.code, ...failure },
    )
  }
  throw error
}
