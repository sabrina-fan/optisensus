export type EditRevisionErrorCode =
  | 'EDIT_REVISION_LAYOUT_PAUSED'
  | 'EDIT_REVISION_INVALID_INPUT'
  | 'EDIT_REVISION_WORKBENCH_FORBIDDEN'
  | 'EDIT_REVISION_FLOW_NOT_FOUND'
  | 'EDIT_REVISION_ANNOTATION_NOT_FOUND'
  | 'EDIT_REVISION_ATTACHMENT_NOT_FOUND'
  | 'EDIT_REVISION_ATTACHMENT_LIMIT'
  | 'EDIT_REVISION_FRAME_JOB_UNAVAILABLE'
  | 'EDIT_REVISION_ASSET_UNAVAILABLE'
  | 'EDIT_REVISION_TEMPLATE_UNAVAILABLE'
  | 'EDIT_REVISION_VERSION_CONFLICT'
  | 'EDIT_REVISION_STALE'
  | 'EDIT_REVISION_PATCH_NOT_FOUND'
  | 'EDIT_REVISION_PATCH_STATE_INVALID'
  | 'EDIT_REVISION_PATCH_INVALID'
  | 'EDIT_REVISION_PATCH_CONFLICT'
  | 'EDIT_REVISION_PATCH_NO_CHANGE'
  | 'EDIT_REVISION_SHELL_FORBIDDEN'
  | 'EDIT_REVISION_CANNOT_UNDO'
  | 'EDIT_REVISION_REASON_REQUIRED'
  | 'EDIT_REVISION_MODEL_PENDING'
  | 'EDIT_REVISION_MODEL_FAILED'
  | 'EDIT_REVISION_DATABASE_NOT_CONFIGURED'

export class EditRevisionError extends Error {
  override readonly name = 'EditRevisionError'
  readonly code: EditRevisionErrorCode

  constructor(code: EditRevisionErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type EditRevisionFailure = { status: number; message: string }

export const EDIT_REVISION_FAILURES: Readonly<Record<EditRevisionErrorCode, EditRevisionFailure>> = {
  EDIT_REVISION_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  EDIT_REVISION_WORKBENCH_FORBIDDEN: { status: 403, message: '取帧批注与改片仅属于 CY 工作台' },
  EDIT_REVISION_FLOW_NOT_FOUND: { status: 404, message: '关联的审批流程不存在或无权访问' },
  EDIT_REVISION_ANNOTATION_NOT_FOUND: { status: 404, message: '批注不存在或无权访问' },
  EDIT_REVISION_ATTACHMENT_NOT_FOUND: { status: 404, message: '批注附件不存在' },
  EDIT_REVISION_ATTACHMENT_LIMIT: { status: 422, message: '每条批注最多绑定 3 张附件' },
  EDIT_REVISION_FRAME_JOB_UNAVAILABLE: { status: 409, message: '所选取帧任务尚未完成或无权访问' },
  EDIT_REVISION_ASSET_UNAVAILABLE: { status: 409, message: '所选素材不存在、类型不支持或无权访问' },
  EDIT_REVISION_TEMPLATE_UNAVAILABLE: { status: 409, message: '所选模板版本不存在或已停用' },
  EDIT_REVISION_VERSION_CONFLICT: {
    status: 409,
    message: '目标修订已更新，请先选择版本后再绑定批注。',
  },
  EDIT_REVISION_LAYOUT_PAUSED: { status: 409, message: '任务已暂停，请先继续执行再生成排版预览。' },
  EDIT_REVISION_STALE: {
    status: 409,
    message: '修订版本已过期，请刷新查看最新修订后重试。',
  },
  EDIT_REVISION_PATCH_NOT_FOUND: { status: 404, message: '配方补丁不存在或无权访问' },
  EDIT_REVISION_PATCH_STATE_INVALID: { status: 409, message: '当前补丁状态不允许执行此操作' },
  EDIT_REVISION_PATCH_INVALID: { status: 422, message: '模型生成的配方补丁不符合受控结构约束' },
  EDIT_REVISION_PATCH_CONFLICT: { status: 409, message: '幂等键对应不同的补丁生成请求' },
  EDIT_REVISION_PATCH_NO_CHANGE: { status: 422, message: '补丁未产生任何配方变更' },
  EDIT_REVISION_SHELL_FORBIDDEN: {
    status: 422,
    message: '已拒绝任意 Shell 命令、脚本执行或路径穿越请求；改片仅允许结构化配方补丁。',
  },
  EDIT_REVISION_CANNOT_UNDO: { status: 422, message: '当前已是初始修订，无法继续撤销' },
  EDIT_REVISION_REASON_REQUIRED: { status: 422, message: '驳回补丁或撤销修订必须填写原因' },
  EDIT_REVISION_MODEL_PENDING: { status: 504, message: '模型状态未确认，请按原要求重试' },
  EDIT_REVISION_MODEL_FAILED: { status: 502, message: '配方补丁模型调用失败' },
  EDIT_REVISION_DATABASE_NOT_CONFIGURED: { status: 503, message: '取帧批注与改片未配置数据库连接' },
}
