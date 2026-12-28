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
  | 'JM_TASK_DELETE_BUSY'
  | 'JM_TASK_PURGED'
  | 'JM_TASK_NOT_DELETED'
  | 'JM_TASK_RESTORE_FAILED'
  | 'JM_TASK_PURGE_FAILED'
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
  | 'JM_BENCHMARK_REQUIRED'
  | 'JM_TRANSCRIPTION_ACTIVE'
  | 'JM_TRANSCRIPTION_OPTIONS_INVALID'
  | 'JM_TRANSCRIPTION_EMPTY'
  | 'JM_SCRIPT_INVALID'
  | 'JM_PLAN_FAILED'
  | 'JM_SEGMENTS_INVALID'
  | 'JM_VOICE_REQUIRED'
  | 'JM_NO_VALID_VOICE'
  | 'JM_PACE_UNRELIABLE'
  | 'JM_PACE_MEASURE_FAILED'
  | 'JM_SEGMENT_NOT_FOUND'
  | 'JM_SEGMENT_MEDIA_INVALID'
  | 'JM_SEGMENT_REVIEW_ACTIVE'
  | 'JM_SEGMENT_REVIEW_REQUIRED'
  | 'JM_SEGMENT_REVIEW_NOT_FOUND'
  | 'JM_SEGMENT_VERSION_NOT_FOUND'
  | 'JM_REVIEW_CONFIRM_REQUIRED'
  | 'JM_REVIEW_OPTIONS_INVALID'
  | 'JM_PROMPT_TOO_LONG'
  | 'JM_PROMPT_INVALID'
  | 'JM_SEGMENT_BUSY'
  | 'JM_FIRST_SEGMENT_REQUIRED'
  | 'JM_TAIL_FRAME_REQUIRED'
  | 'JM_TAIL_FRAME_SOURCE_TOO_SMALL'
  | 'JM_TAIL_FRAME_SIZE_MISMATCH'
  | 'JM_TAIL_FRAME_FAILED'
  | 'JM_BUDGET_INVALID'
  | 'JM_PRICING_RULE_MISSING'
  | 'JM_BUDGET_ACCOUNT_MISSING'
  | 'JM_TASK_BUDGET_EXCEEDED'
  | 'JM_BUDGET_EXCEEDED'
  | 'JM_BUDGET_REQUEST_NOT_FOUND'
  | 'JM_BUDGET_REQUEST_CONFLICT'
  | 'JM_SEGMENT_BUDGET_ACTIVE'
  | 'JM_BUDGET_REVIEW_REQUIRED'
  | 'JM_BUDGET_STATE_INVALID'
  | 'JM_REVERSAL_EXCEEDS_SETTLED'
  | 'JM_LEDGER_IDEMPOTENCY_CONFLICT'
  | 'JM_STATE_INCONSISTENT'
  | 'JM_TOUR_OPTIONS_INVALID'
  | 'JM_TOUR_PLAN_INVALID'
  | 'JM_TOUR_NOT_ENABLED'
  | 'JM_TOUR_NO_PENDING'
  | 'JM_MATERIAL_LICENSE_REQUIRED'
  | 'JM_WATERMARK_LICENSE_REQUIRED'
  | 'JM_WATERMARK_ERASE_FORBIDDEN'
  | 'JM_COMPOSITION_NOT_FOUND'
  | 'JM_COMPOSITION_MEDIA_INVALID'
  | 'JM_COMPOSITION_FAILED'
  | 'JM_COMPOSITION_ARCHIVE_FAILED'
  | 'JM_GENERATION_STOPPED'
  | 'JM_REMAKE_PREVIEW_STALE'
  | 'JM_GENERATION_CONFLICT'
  | 'JM_GENERATION_IN_PROGRESS'
  | 'JM_GENERATION_NOT_FOUND'
  | 'JM_GENERATION_REFERENCE_INVALID'
  | 'JM_REFERENCE_ROLE_INVALID'
  | 'JM_REFERENCE_INVALID'
  | 'JM_REFERENCE_NOT_FOUND'
  | 'JM_REFERENCE_FAILED'
  | 'JM_REFERENCE_PROCESS_FAILED'
  | 'JM_WARDROBE_LOW_QUALITY'
  | 'JM_WARDROBE_FAILED'
  | 'JM_WARDROBE_NOT_ENABLED'
  | 'JM_APPEARANCE_COPY_INVALID'
  | 'JM_DRAFT_TASK_MISMATCH'
  | 'JM_DRAFT_INVALID'
  | 'JM_DRAFT_TOO_LARGE'
  | 'JM_RESTART_CONFIRM_REQUIRED'
  | 'JM_ROUND_NOT_FOUND'
  | 'JM_TASK_BUSY'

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
  JM_TASK_DELETE_BUSY: 409,
  JM_TASK_PURGED: 409,
  JM_TASK_NOT_DELETED: 409,
  JM_TASK_RESTORE_FAILED: 503,
  JM_TASK_PURGE_FAILED: 503,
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
  JM_BENCHMARK_REQUIRED: 409,
  JM_TRANSCRIPTION_ACTIVE: 409,
  JM_TRANSCRIPTION_OPTIONS_INVALID: 400,
  JM_TRANSCRIPTION_EMPTY: 422,
  JM_SCRIPT_INVALID: 400,
  JM_PLAN_FAILED: 422,
  JM_SEGMENTS_INVALID: 422,
  JM_VOICE_REQUIRED: 409,
  JM_NO_VALID_VOICE: 422,
  JM_PACE_UNRELIABLE: 422,
  JM_PACE_MEASURE_FAILED: 502,
  JM_SEGMENT_NOT_FOUND: 404,
  JM_SEGMENT_MEDIA_INVALID: 400,
  JM_SEGMENT_REVIEW_ACTIVE: 409,
  JM_SEGMENT_REVIEW_REQUIRED: 409,
  JM_SEGMENT_REVIEW_NOT_FOUND: 404,
  JM_SEGMENT_VERSION_NOT_FOUND: 404,
  JM_REVIEW_CONFIRM_REQUIRED: 400,
  JM_REVIEW_OPTIONS_INVALID: 400,
  JM_PROMPT_TOO_LONG: 422,
  JM_PROMPT_INVALID: 422,
  JM_SEGMENT_BUSY: 409,
  JM_FIRST_SEGMENT_REQUIRED: 409,
  JM_TAIL_FRAME_REQUIRED: 409,
  JM_TAIL_FRAME_SOURCE_TOO_SMALL: 422,
  JM_TAIL_FRAME_SIZE_MISMATCH: 502,
  JM_TAIL_FRAME_FAILED: 502,
  JM_BUDGET_INVALID: 422,
  JM_PRICING_RULE_MISSING: 409,
  JM_BUDGET_ACCOUNT_MISSING: 409,
  JM_TASK_BUDGET_EXCEEDED: 409,
  JM_BUDGET_EXCEEDED: 409,
  JM_BUDGET_REQUEST_NOT_FOUND: 404,
  JM_BUDGET_REQUEST_CONFLICT: 409,
  JM_SEGMENT_BUDGET_ACTIVE: 409,
  JM_BUDGET_REVIEW_REQUIRED: 409,
  JM_BUDGET_STATE_INVALID: 409,
  JM_REVERSAL_EXCEEDS_SETTLED: 409,
  JM_LEDGER_IDEMPOTENCY_CONFLICT: 409,
  JM_STATE_INCONSISTENT: 409,
  JM_TOUR_OPTIONS_INVALID: 400,
  JM_TOUR_PLAN_INVALID: 400,
  JM_TOUR_NOT_ENABLED: 409,
  JM_TOUR_NO_PENDING: 409,
  JM_MATERIAL_LICENSE_REQUIRED: 403,
  JM_WATERMARK_LICENSE_REQUIRED: 403,
  JM_WATERMARK_ERASE_FORBIDDEN: 403,
  JM_COMPOSITION_NOT_FOUND: 404,
  JM_COMPOSITION_MEDIA_INVALID: 422,
  JM_COMPOSITION_FAILED: 502,
  JM_COMPOSITION_ARCHIVE_FAILED: 502,
  JM_GENERATION_STOPPED: 409,
  JM_REMAKE_PREVIEW_STALE: 409,
  JM_GENERATION_CONFLICT: 409,
  JM_GENERATION_IN_PROGRESS: 409,
  JM_GENERATION_NOT_FOUND: 404,
  JM_GENERATION_REFERENCE_INVALID: 409,
  JM_REFERENCE_ROLE_INVALID: 400,
  JM_REFERENCE_INVALID: 422,
  JM_REFERENCE_NOT_FOUND: 404,
  JM_REFERENCE_FAILED: 502,
  JM_REFERENCE_PROCESS_FAILED: 502,
  JM_WARDROBE_LOW_QUALITY: 422,
  JM_WARDROBE_FAILED: 502,
  JM_WARDROBE_NOT_ENABLED: 409,
  JM_APPEARANCE_COPY_INVALID: 400,
  JM_DRAFT_TASK_MISMATCH: 400,
  JM_DRAFT_INVALID: 400,
  JM_DRAFT_TOO_LARGE: 413,
  JM_RESTART_CONFIRM_REQUIRED: 400,
  JM_ROUND_NOT_FOUND: 404,
  JM_TASK_BUSY: 409,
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
  | 'task_purged'
  | 'task_not_deleted'
  | 'task_delete_busy'
  | 'task_restore_failed'
  | 'transcription_active'
  | 'benchmark_not_found'
  | 'benchmark_not_pending'
  | 'segment_not_found'
  | 'segment_upload_not_found'
  | 'segment_upload_not_pending'
  | 'segment_version_not_found'
  | 'review_active'
  | 'segment_review_not_found'
  | 'review_conflict'
  | 'state_conflict'
  | 'composition_conflict'
  | 'generation_version_conflict'
  | 'generation_conflict'
  | 'reference_conflict'
  | 'wardrobe_conflict'
  | 'round_not_found'

export class JmStoreConflictError extends Error {
  override readonly name = 'JmStoreConflictError'
  readonly reason: JmStoreConflictReason

  constructor(reason: JmStoreConflictReason) {
    super(`JM store conflict: ${reason}`)
    this.reason = reason
  }
}

const storeConflictMapping: Readonly<Record<JmStoreConflictReason, readonly [JmErrorCode, string]>> = {
  library_not_found: ['JM_LIBRARY_NOT_FOUND', '素材不存在或无权访问'],
  library_deleted: ['JM_LIBRARY_DELETED', '素材已移入回收站'],
  library_not_active: ['JM_LIBRARY_DELETED', '素材已移入回收站'],
  library_restore_conflict: ['JM_LIBRARY_RESTORE_CONFLICT', '素材库已有同编号素材，未覆盖'],
  upload_not_found: ['JM_UPLOAD_NOT_FOUND', '上传会话不存在或无权访问'],
  upload_not_pending: ['JM_UPLOAD_NOT_PENDING', '上传会话已结束，请重新选择或上传'],
  task_not_found: ['JM_TASK_NOT_FOUND', '任务不存在或无权访问'],
  task_conflict: ['JM_TASK_CONFLICT', '任务已变化，请刷新后重试'],
  task_purged: ['JM_TASK_PURGED', '任务已彻底清理'],
  task_not_deleted: ['JM_TASK_NOT_DELETED', '任务未在回收站中'],
  task_delete_busy: ['JM_TASK_DELETE_BUSY', '任务正在处理中，暂时无法删除'],
  task_restore_failed: ['JM_TASK_RESTORE_FAILED', '恢复任务失败，请稍后重试'],
  transcription_active: ['JM_TRANSCRIPTION_ACTIVE', '已有转写任务进行中，请等待完成'],
  benchmark_not_found: ['JM_UPLOAD_NOT_FOUND', '对标视频上传会话不存在或无权访问'],
  benchmark_not_pending: ['JM_UPLOAD_NOT_PENDING', '对标视频上传会话已结束，请重新选择或上传'],
  segment_not_found: ['JM_SEGMENT_NOT_FOUND', '片段不存在或无权访问'],
  segment_upload_not_found: ['JM_UPLOAD_NOT_FOUND', '视频上传会话不存在或无权访问'],
  segment_upload_not_pending: ['JM_UPLOAD_NOT_PENDING', '视频上传会话已结束，请重新选择或上传'],
  segment_version_not_found: ['JM_SEGMENT_VERSION_NOT_FOUND', '片段版本不存在或无权访问'],
  review_active: ['JM_SEGMENT_REVIEW_ACTIVE', '该片段正在复核，请稍候'],
  segment_review_not_found: ['JM_SEGMENT_REVIEW_NOT_FOUND', '复核记录不存在或无权访问'],
  review_conflict: ['JM_STATE_INCONSISTENT', '片段复核状态异常，请重试'],
  state_conflict: ['JM_STATE_INCONSISTENT', '素材状态异常，请重试'],
  composition_conflict: ['JM_TASK_CONFLICT', '任务已变化，请刷新后重试'],
  generation_version_conflict: ['JM_GENERATION_CONFLICT', '片段版本已变化，旧生成结果不能覆盖新版本'],
  generation_conflict: ['JM_GENERATION_CONFLICT', '生成请求冲突，请刷新后重试'],
  reference_conflict: ['JM_TASK_CONFLICT', '任务已变化，请刷新后重试'],
  wardrobe_conflict: ['JM_TASK_CONFLICT', '任务已变化，请刷新后重试'],
  round_not_found: ['JM_ROUND_NOT_FOUND', '历史轮次不存在或无权访问'],
}

export function storeConflictAsJmError(error: JmStoreConflictError): JmError {
  const [code, message] = storeConflictMapping[error.reason]
  return new JmError(code, message, 'jm_store_conflict')
}
