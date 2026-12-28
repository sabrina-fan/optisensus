export type EditorDeliveryErrorCode =
  | 'DELIVERY_INVALID_INPUT'
  | 'DELIVERY_WORKBENCH_FORBIDDEN'
  | 'DELIVERY_DATABASE_NOT_CONFIGURED'
  | 'DELIVERY_PLATFORM_UNAVAILABLE'
  | 'HANDOFF_SOURCE_MISSING'
  | 'HANDOFF_SOURCE_UNSUPPORTED'
  | 'HANDOFF_BOOK_NOT_FOUND'
  | 'HANDOFF_REFERENCE_FAILED'
  | 'EXPORT_NOT_INITIALIZED'
  | 'EXPORT_ASSET_MISSING'
  | 'EXPORT_NOT_FOUND'
  | 'EXPORT_REVISION_NOT_FOUND'
  | 'EXPORT_ITEM_NOT_FOUND'
  | 'EXPORT_ITEM_NOT_READY'
  | 'EXPORT_ITEM_BUSY'
  | 'EXPORT_ITEM_ALREADY_READY'
  | 'EXPORT_RENDER_FAILED'
  | 'EXPORT_UPLOAD_FAILED'
  | 'EXPORT_PACKAGE_FAILED'
  | 'EXPORT_DOWNLOAD_FAILED'

export type EditorDeliveryFailure = { status: number; message: string; reason: string }

export const EDITOR_DELIVERY_FAILURES: Readonly<Record<EditorDeliveryErrorCode, EditorDeliveryFailure>> = {
  DELIVERY_INVALID_INPUT: {
    status: 400,
    message: '请求参数不合法',
    reason: 'delivery_invalid_input',
  },
  DELIVERY_WORKBENCH_FORBIDDEN: {
    status: 403,
    message: '成片与工程交接仅属于 CY 工作台',
    reason: 'delivery_workbench_forbidden',
  },
  DELIVERY_DATABASE_NOT_CONFIGURED: {
    status: 503,
    message: '成片与工程交接未配置数据库连接',
    reason: 'delivery_database_not_configured',
  },
  DELIVERY_PLATFORM_UNAVAILABLE: {
    status: 503,
    message: '存储服务暂不可用，原任务与导出历史未受影响。',
    reason: 'delivery_platform_unavailable',
  },
  HANDOFF_SOURCE_MISSING: {
    status: 409,
    message: '源素材缺失或不可访问，无法交接；原任务与导出历史未受影响。',
    reason: 'handoff_source_missing',
  },
  HANDOFF_SOURCE_UNSUPPORTED: {
    status: 422,
    message: '源成片仅支持视频素材。',
    reason: 'handoff_source_unsupported',
  },
  HANDOFF_BOOK_NOT_FOUND: {
    status: 404,
    message: '图书草稿来源不存在或无权访问，原任务未受影响。',
    reason: 'handoff_book_not_found',
  },
  HANDOFF_REFERENCE_FAILED: {
    status: 503,
    message: '交接工程素材登记失败，请重试；原任务未受影响。',
    reason: 'handoff_reference_failed',
  },
  EXPORT_NOT_INITIALIZED: {
    status: 409,
    message: '工程时间线尚未初始化，无法导出。',
    reason: 'export_not_initialized',
  },
  EXPORT_ASSET_MISSING: {
    status: 409,
    message: '工程素材缺失或不可访问，无法导出；原工程与修订未受影响。',
    reason: 'export_asset_missing',
  },
  EXPORT_NOT_FOUND: {
    status: 404,
    message: '导出记录不存在或无权访问。',
    reason: 'export_not_found',
  },
  EXPORT_REVISION_NOT_FOUND: {
    status: 404,
    message: '导出的工程修订不存在或无权访问。',
    reason: 'export_revision_not_found',
  },
  EXPORT_ITEM_NOT_FOUND: {
    status: 404,
    message: '导出项不存在或无权访问。',
    reason: 'export_item_not_found',
  },
  EXPORT_ITEM_NOT_READY: {
    status: 409,
    message: '导出项尚未就绪，无法下载。',
    reason: 'export_item_not_ready',
  },
  EXPORT_ITEM_BUSY: {
    status: 409,
    message: '导出项正在处理或已更新，请刷新导出历史。',
    reason: 'export_item_busy',
  },
  EXPORT_ITEM_ALREADY_READY: {
    status: 409,
    message: '导出项已就绪，无需重试。',
    reason: 'export_item_already_ready',
  },
  EXPORT_RENDER_FAILED: {
    status: 422,
    message: '成片渲染失败，可单独重试该导出项。',
    reason: 'export_render_failed',
  },
  EXPORT_UPLOAD_FAILED: {
    status: 502,
    message: '导出文件上传失败，可单独重试该导出项。',
    reason: 'export_upload_failed',
  },
  EXPORT_PACKAGE_FAILED: {
    status: 422,
    message: '工程包生成失败，可单独重试该导出项。',
    reason: 'export_package_failed',
  },
  EXPORT_DOWNLOAD_FAILED: {
    status: 502,
    message: '导出文件暂不可下载，请稍后重试。',
    reason: 'export_download_failed',
  },
}

export class EditorDeliveryError extends Error {
  override readonly name = 'EditorDeliveryError'
  readonly code: EditorDeliveryErrorCode

  constructor(code: EditorDeliveryErrorCode, message?: string) {
    super(message ?? EDITOR_DELIVERY_FAILURES[code].message)
    this.code = code
  }
}

export function deliveryFailureOf(
  error: EditorDeliveryError,
): EditorDeliveryFailure & { code: EditorDeliveryErrorCode; message: string } {
  const failure = EDITOR_DELIVERY_FAILURES[error.code]
  return {
    ...failure,
    code: error.code,
    message: error.message.length > 0 ? error.message : failure.message,
  }
}
