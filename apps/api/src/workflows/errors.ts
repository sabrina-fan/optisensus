import type { WorkflowErrorCode } from './types.ts'

export const WORKFLOW_FAILURES: Readonly<Record<WorkflowErrorCode, { status: number; message: string }>> = {
  INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  WORKFLOW_KIND_MISMATCH: { status: 400, message: '工作流类型与当前工作台不匹配' },
  WORKFLOW_INVALID_DEFINITION: { status: 400, message: '工作流定义不合法' },
  WORKFLOW_CYCLE: { status: 400, message: '工作流存在循环依赖' },
  WORKFLOW_INPUT_MISSING: { status: 400, message: '缺少必需的工作流输入' },
  WORKFLOW_NOT_FOUND: { status: 404, message: '工作流不存在' },
  WORKFLOW_VERSION_CONFLICT: { status: 409, message: '工作流版本冲突，请刷新后重试' },
  WORKFLOW_RUN_NOT_FOUND: { status: 404, message: '工作流运行不存在' },
  WORKFLOW_RUN_NOT_FAILED: { status: 409, message: '仅失败的工作流运行可以恢复' },
  WORKFLOW_STEP_NOT_WAITING: { status: 409, message: '当前步骤不在等待确认状态' },
  WORKFLOW_STEP_NOT_FOUND: { status: 404, message: '工作流步骤不存在' },
}
