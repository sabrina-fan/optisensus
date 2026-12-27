import type { WorkbenchAccessService, AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import type { AccessResult } from '../access-policy.js'
import type { CanvasAssistantStore } from '../canvas-assistant-store/index.js'
import type { AssistantAuditInput } from '../canvas-assistant-gateway.js'
import { currentTraceId } from '../observability-context.js'
import type { AccessGuard } from '../access-guard.js'
import { assistantFailure, assistantScopeOf, type AssistantRoute } from '../canvas-assistant-http.js'
import { AssistantError } from './errors.js'
import { CanvasError } from '../canvas/index.js'
import type { CanvasScope } from '../canvas/index.js'
import type { AssistantHttpScope } from '../canvas-assistant-http.js'
const canvasFailureByCode: Readonly<Record<string, { status: number; message: string }>> = {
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

function denyAssistantError(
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

export async function withAssistantScope<T extends AccessResult>(
  { guard, workbench }: { guard: AccessGuard; workbench: WorkbenchAccessService },
  route: AssistantRoute,
  action: string,
  writable: boolean,
  operation: (scope: AssistantHttpScope) => Promise<T>,
): Promise<T> {
  const authorized: AuthorizedWorkbenchScope = await workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    action,
    writable,
  )
  if (authorized.workbench !== 'ic') {
    guard.deny(
      action,
      'assistant_workbench_forbidden',
      { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
      { code: 'ASSISTANT_WORKBENCH_FORBIDDEN', message: '画布助手仅属于 IC 工作台', status: 403 },
    )
  }
  const scope: AssistantHttpScope = { ...authorized, workbench: 'ic' }
  try {
    return await operation(scope)
  } catch (error) {
    return denyAssistantError(guard, action, scope, error)
  }
}

export async function recordAssistantAudit(
  store: CanvasAssistantStore,
  guard: AccessGuard,
  scope: AssistantHttpScope,
  canvasId: string,
  entry: AssistantAuditInput,
) {
  const traceId = currentTraceId()
  await store.appendAudit({
    scope: assistantScopeOf(scope),
    canvasId,
    ...entry,
    ...(traceId === undefined ? {} : { traceId }),
  })
  guard.log('canvas.assistant.audit', {
    outcome: entry.outcome,
    action: entry.action,
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    canvasId,
    ...(entry.grantId ? { grantId: entry.grantId } : {}),
    ...(entry.changeId ? { changeId: entry.changeId } : {}),
    ...(entry.toolName ? { toolName: entry.toolName } : {}),
    ...(entry.reason ? { code: entry.reason } : {}),
  })
}
