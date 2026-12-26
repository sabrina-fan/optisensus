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
