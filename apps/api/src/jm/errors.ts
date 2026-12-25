export type JmErrorCode =
  | 'INVALID_JM_INPUT'
  | 'JM_NAME_REQUIRED'
  | 'JM_DELETE_CONFIRM_REQUIRED'
  | 'JM_WORKBENCH_FORBIDDEN'
  | 'JM_LIBRARY_NOT_FOUND'
  | 'JM_LIBRARY_DELETED'
  | 'JM_LIBRARY_NOT_READY'
  | 'JM_LIBRARY_RESTORE_CONFLICT'
  | 'JM_UPLOAD_ROLE_INVALID'
  | 'JM_UPLOAD_FORMAT_UNSUPPORTED'
  | 'JM_UPLOAD_TOO_LARGE'
  | 'JM_UPLOAD_NOT_FOUND'
  | 'JM_UPLOAD_NOT_PENDING'
  | 'JM_UPLOAD_DIGEST_MISMATCH'
  | 'JM_MEDIA_NOT_FOUND'
  | 'JM_PURPOSE_MISMATCH'
  | 'JM_AUTHORIZATION_DENIED'
  | 'JM_AUTHORIZATION_EXPIRED'
  | 'JM_TASK_NOT_FOUND'
  | 'JM_TASK_LOCKED'
  | 'JM_TASK_CONFLICT'
  | 'JM_SCRIPT_REQUIRED'
  | 'JM_MATERIAL_REQUIRED'
  | 'JM_MATERIAL_UNAVAILABLE'
  | 'JM_MODEL_REQUIRED'
  | 'JM_MODEL_NOT_FOUND'
  | 'JM_MODEL_UNAVAILABLE'
  | 'JM_MODEL_DISABLED'
  | 'JM_AUTHORIZATION_REVOKED'
  | 'JM_MODEL_CONFIG_CHANGED'
  | 'JM_MODEL_PARAMETERS_INVALID'
  | 'JM_PLAN_FAILED'
  | 'JM_SEGMENTS_INVALID'
  | 'JM_VOICE_REQUIRED'
  | 'JM_NO_VALID_VOICE'
  | 'JM_PACE_UNRELIABLE'
  | 'JM_PACE_MEASURE_FAILED'
  | 'JM_STATE_INCONSISTENT'

export type JmErrorReason = 'identity_tampering' | 'invalid_jm_input' | 'jm_rule' | 'jm_store_conflict'

const failureStatus: Readonly<Record<JmErrorCode, number>> = {
  INVALID_JM_INPUT: 400,
  JM_NAME_REQUIRED: 400,
  JM_DELETE_CONFIRM_REQUIRED: 400,
  JM_WORKBENCH_FORBIDDEN: 403,
  JM_LIBRARY_NOT_FOUND: 404,
  JM_LIBRARY_DELETED: 409,
  JM_LIBRARY_NOT_READY: 409,
  JM_LIBRARY_RESTORE_CONFLICT: 409,
  JM_UPLOAD_ROLE_INVALID: 400,
  JM_UPLOAD_FORMAT_UNSUPPORTED: 400,
  JM_UPLOAD_TOO_LARGE: 413,
  JM_UPLOAD_NOT_FOUND: 404,
  JM_UPLOAD_NOT_PENDING: 409,
  JM_UPLOAD_DIGEST_MISMATCH: 422,
  JM_MEDIA_NOT_FOUND: 404,
  JM_PURPOSE_MISMATCH: 409,
  JM_AUTHORIZATION_DENIED: 403,
  JM_AUTHORIZATION_EXPIRED: 403,
  JM_TASK_NOT_FOUND: 404,
  JM_TASK_LOCKED: 409,
  JM_TASK_CONFLICT: 409,
  JM_SCRIPT_REQUIRED: 409,
  JM_MATERIAL_REQUIRED: 409,
  JM_MATERIAL_UNAVAILABLE: 409,
  JM_MODEL_REQUIRED: 409,
  JM_MODEL_NOT_FOUND: 404,
  JM_MODEL_UNAVAILABLE: 409,
  JM_MODEL_DISABLED: 403,
  JM_AUTHORIZATION_REVOKED: 403,
  JM_MODEL_CONFIG_CHANGED: 409,
  JM_MODEL_PARAMETERS_INVALID: 400,
  JM_PLAN_FAILED: 422,
  JM_SEGMENTS_INVALID: 422,
  JM_VOICE_REQUIRED: 409,
  JM_NO_VALID_VOICE: 422,
  JM_PACE_UNRELIABLE: 422,
  JM_PACE_MEASURE_FAILED: 502,
  JM_STATE_INCONSISTENT: 409,
}

export function jmFailureStatus(code: JmErrorCode): number {
  return failureStatus[code]
}

export class JmError extends Error {
  override readonly name = 'JmError'
  readonly code: JmErrorCode
  readonly reason: JmErrorReason

  constructor(code: JmErrorCode, message: string, reason: JmErrorReason = 'jm_rule') {
    super(message)
    this.code = code
    this.reason = reason
  }
}

export type JmStoreConflictReason =
  | 'library_not_found'
  | 'library_deleted'
  | 'library_not_active'
  | 'library_restore_conflict'
  | 'upload_not_found'
  | 'upload_not_pending'
  | 'task_not_found'
  | 'task_conflict'
  | 'state_conflict'

export class JmStoreConflictError extends Error {
  override readonly name = 'JmStoreConflictError'
  readonly reason: JmStoreConflictReason

  constructor(reason: JmStoreConflictReason) {
    super(`JM store conflict: ${reason}`)
    this.reason = reason
  }
}

export function storeConflictAsJmError(error: JmStoreConflictError): JmError {
  switch (error.reason) {
    case 'library_not_found':
      return new JmError('JM_LIBRARY_NOT_FOUND', '素材不存在或无权访问', 'jm_store_conflict')
    case 'library_deleted':
    case 'library_not_active':
      return new JmError('JM_LIBRARY_DELETED', '素材已移入回收站', 'jm_store_conflict')
    case 'library_restore_conflict':
      return new JmError('JM_LIBRARY_RESTORE_CONFLICT', '素材库已有同编号素材，未覆盖', 'jm_store_conflict')
    case 'upload_not_found':
      return new JmError('JM_UPLOAD_NOT_FOUND', '上传会话不存在或无权访问', 'jm_store_conflict')
    case 'upload_not_pending':
      return new JmError('JM_UPLOAD_NOT_PENDING', '上传会话已结束，请重新选择或上传', 'jm_store_conflict')
    case 'task_not_found':
      return new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问', 'jm_store_conflict')
    case 'task_conflict':
      return new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试', 'jm_store_conflict')
    case 'state_conflict':
      return new JmError('JM_STATE_INCONSISTENT', '素材状态异常，请重试', 'jm_store_conflict')
  }
}
