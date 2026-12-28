export type EditApprovalErrorCode =
  | 'EDIT_ORIGINAL_UNAVAILABLE'
  | 'EDIT_ORIGINAL_INVALID'
  | 'EDIT_EDITOR_REVISION_MISMATCH'
  | 'EDIT_APPROVAL_INVALID_INPUT'
  | 'EDIT_APPROVAL_WORKBENCH_FORBIDDEN'
  | 'EDIT_APPROVAL_NOT_FOUND'
  | 'EDIT_APPROVAL_SNAPSHOT_NOT_FOUND'
  | 'EDIT_APPROVAL_SNAPSHOT_INVALID'
  | 'EDIT_APPROVAL_PROPOSAL_NOT_FOUND'
  | 'EDIT_APPROVAL_PROPOSAL_INVALID'
  | 'EDIT_APPROVAL_PROPOSAL_UNAVAILABLE'
  | 'EDIT_APPROVAL_ANALYSIS_UNAVAILABLE'
  | 'EDIT_APPROVAL_VERSION_MISMATCH'
  | 'EDIT_APPROVAL_STAGE_INVALID'
  | 'EDIT_APPROVAL_ALREADY_FINAL'
  | 'EDIT_APPROVAL_NOT_ACTIVE'
  | 'EDIT_APPROVAL_SLOT_INVALID'
  | 'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID'
  | 'EDIT_APPROVAL_RECHOOSE_EXHAUSTED'
  | 'EDIT_APPROVAL_REASON_REQUIRED'
  | 'EDIT_APPROVAL_NO_CHANGE'
  | 'EDIT_APPROVAL_RENDER_FAILED'
  | 'EDIT_APPROVAL_PLAYBACK_UNAVAILABLE'
  | 'EDIT_APPROVAL_BUSY'
  | 'EDIT_APPROVAL_CONFLICT'
  | 'EDIT_APPROVAL_PAUSED'
  | 'EDIT_APPROVAL_ALREADY_PAUSED'
  | 'EDIT_APPROVAL_CHECKPOINT_NOT_FOUND'
  | 'EDIT_APPROVAL_CHECKPOINT_STALE'
  | 'EDIT_APPROVAL_TARGET_INVALID'
  | 'EDIT_APPROVAL_DATABASE_NOT_CONFIGURED'

export class EditApprovalError extends Error {
  override readonly name = 'EditApprovalError'
  readonly code: EditApprovalErrorCode

  constructor(code: EditApprovalErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type EditApprovalFailure = { status: number; message: string }

export const EDIT_APPROVAL_FAILURES: Readonly<Record<EditApprovalErrorCode, EditApprovalFailure>> = {
  EDIT_ORIGINAL_UNAVAILABLE: { status: 404, message: '原片版本不存在或项目引用已失效' },
  EDIT_EDITOR_REVISION_MISMATCH: { status: 409, message: '工程修订不存在或与原片不一致，请重新选择' },
  EDIT_ORIGINAL_INVALID: { status: 422, message: '原片、音轨或代表段不符合工程要求' },
  EDIT_APPROVAL_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  EDIT_APPROVAL_WORKBENCH_FORBIDDEN: { status: 403, message: '截图与样片审批仅属于 CY 工作台' },
  EDIT_APPROVAL_NOT_FOUND: { status: 404, message: '审批流程不存在或无权访问' },
  EDIT_APPROVAL_SNAPSHOT_NOT_FOUND: { status: 404, message: '动画快照不存在或无权访问' },
  EDIT_APPROVAL_SNAPSHOT_INVALID: { status: 422, message: '动画快照不符合可渲染配方约定' },
  EDIT_APPROVAL_PROPOSAL_NOT_FOUND: { status: 404, message: '风格提案不存在或无权访问' },
  EDIT_APPROVAL_PROPOSAL_INVALID: { status: 422, message: '风格提案内容不适用于画面审批' },
  EDIT_APPROVAL_PROPOSAL_UNAVAILABLE: {
    status: 409,
    message: '风格提案绑定的来源与当前来源不一致，不能用于审批',
  },
  EDIT_APPROVAL_ANALYSIS_UNAVAILABLE: { status: 409, message: '参考片分析不可用，请重新分析参考片' },
  EDIT_APPROVAL_VERSION_MISMATCH: {
    status: 409,
    message: '版本已更新，请查看左边的最新结果后再确认。',
  },
  EDIT_APPROVAL_STAGE_INVALID: { status: 409, message: '当前审批阶段不允许该操作' },
  EDIT_APPROVAL_ALREADY_FINAL: { status: 409, message: '当前样片已经生成过成片。' },
  EDIT_APPROVAL_NOT_ACTIVE: { status: 409, message: '当前没有可撤销的确认。' },
  EDIT_APPROVAL_SLOT_INVALID: { status: 422, message: '请选择 A、B、C 中的一套排版方案。' },
  EDIT_APPROVAL_REFERENCE_FRAMES_INVALID: {
    status: 422,
    message: '参考模式必须恰好确认同一分析区间内 3 个不同关键帧。',
  },
  EDIT_APPROVAL_RECHOOSE_EXHAUSTED: { status: 409, message: '已没有未查看过的候选方案，请更换版本。' },
  EDIT_APPROVAL_REASON_REQUIRED: { status: 422, message: '退回或撤销必须填写原因。' },
  EDIT_APPROVAL_NO_CHANGE: { status: 422, message: '新版本输入与当前版本一致，无需换版。' },
  EDIT_APPROVAL_RENDER_FAILED: { status: 502, message: '样片或成片渲染未通过核对。' },
  EDIT_APPROVAL_PLAYBACK_UNAVAILABLE: { status: 502, message: '播放授权暂不可用，请刷新后重试。' },
  EDIT_APPROVAL_BUSY: { status: 409, message: '任务正在处理，请稍后再试。' },
  EDIT_APPROVAL_CONFLICT: { status: 409, message: '审批流程已被更新，请刷新后重试。' },
  EDIT_APPROVAL_PAUSED: {
    status: 409,
    message: '任务已暂停，请先继续执行，再提交新的确认或修改。',
  },
  EDIT_APPROVAL_ALREADY_PAUSED: { status: 409, message: '任务已暂停，请先继续执行。' },
  EDIT_APPROVAL_CHECKPOINT_NOT_FOUND: {
    status: 404,
    message: '暂停检查点不存在或无权访问。',
  },
  EDIT_APPROVAL_CHECKPOINT_STALE: {
    status: 409,
    message: '暂停检查点已失效，请重新暂停保存最新检查点。',
  },
  EDIT_APPROVAL_TARGET_INVALID: { status: 422, message: '暂停目标阶段不合法。' },
  EDIT_APPROVAL_DATABASE_NOT_CONFIGURED: { status: 503, message: '截图与样片审批未配置数据库连接。' },
}
