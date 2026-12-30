export type ProjectHistoryErrorCode =
  | 'HISTORY_TEXT_MISSING'
  | 'HISTORY_TEXT_TOO_LONG'
  | 'HISTORY_TASK_CONFLICT'
  | 'HISTORY_INVALID_INPUT'
  | 'HISTORY_WORKBENCH_FORBIDDEN'
  | 'HISTORY_NOT_FOUND'
  | 'HISTORY_GRANT_NOT_FOUND'
  | 'HISTORY_REFERENCE_NOT_FOUND'
  | 'HISTORY_DELETED_REFERENCE_FORBIDDEN'
  | 'HISTORY_CONFIRMATION_REQUIRED'
  | 'HISTORY_EXPIRED'
  | 'HISTORY_PURGED'
  | 'HISTORY_DIGEST_MISMATCH'
  | 'HISTORY_RESTORE_CONFLICT'
  | 'HISTORY_ACCESS_REVOKED'
  | 'HISTORY_ACCESS_EXPIRED'
  | 'HISTORY_ACCESS_RECYCLED'
  | 'HISTORY_ACCESS_PURGED'
  | 'HISTORY_OUTPUT_UNAVAILABLE'
  | 'HISTORY_DATABASE_NOT_CONFIGURED'

export type ProjectHistoryFailure = { status: number; message: string }

export class ProjectHistoryError extends Error {
  override readonly name = 'ProjectHistoryError'
  readonly code: ProjectHistoryErrorCode

  constructor(code: ProjectHistoryErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const PROJECT_HISTORY_FAILURES: Readonly<Record<ProjectHistoryErrorCode, ProjectHistoryFailure>> = {
  HISTORY_TEXT_MISSING: { status: 410, message: '此版本未保存正文，不可恢复。' },
  HISTORY_TEXT_TOO_LONG: { status: 413, message: '正文超过 120000 字上限，无法展开。' },
  HISTORY_TASK_CONFLICT: { status: 409, message: '任务状态冲突' },
  HISTORY_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  HISTORY_WORKBENCH_FORBIDDEN: { status: 403, message: '版本历史与回收仅属于 CY 工作台' },
  HISTORY_NOT_FOUND: { status: 404, message: '历史版本不存在或无权访问' },
  HISTORY_GRANT_NOT_FOUND: { status: 404, message: '访问链接不存在或无权访问' },
  HISTORY_REFERENCE_NOT_FOUND: { status: 404, message: '引用记录不存在或无权访问' },
  HISTORY_DELETED_REFERENCE_FORBIDDEN: {
    status: 409,
    message: '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
  },
  HISTORY_CONFIRMATION_REQUIRED: { status: 422, message: '删除必须明确确认后才能移入回收区' },
  HISTORY_EXPIRED: { status: 410, message: '该成片已超过恢复期限' },
  HISTORY_PURGED: { status: 410, message: '该成片已到期清理' },
  HISTORY_DIGEST_MISMATCH: { status: 409, message: '恢复前摘要比对失败，原片与历史记录不一致' },
  HISTORY_RESTORE_CONFLICT: { status: 409, message: '历史版本状态已变化，请刷新后重试' },
  HISTORY_ACCESS_REVOKED: { status: 410, message: '访问链接已撤销，请重新获取' },
  HISTORY_ACCESS_EXPIRED: { status: 410, message: '访问链接已过期，请重新获取' },
  HISTORY_ACCESS_RECYCLED: { status: 410, message: '该成片已移入回收区，请恢复后再访问' },
  HISTORY_ACCESS_PURGED: { status: 410, message: '该成片已到期清理，无法访问' },
  HISTORY_OUTPUT_UNAVAILABLE: { status: 502, message: '成片对象暂不可用，请稍后重试' },
  HISTORY_DATABASE_NOT_CONFIGURED: { status: 503, message: '版本历史与回收未配置数据库连接' },
}
