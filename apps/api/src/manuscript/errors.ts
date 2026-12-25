export type ManuscriptErrorCode =
  | 'MANUSCRIPT_INVALID_INPUT'
  | 'MANUSCRIPT_WORKBENCH_FORBIDDEN'
  | 'MANUSCRIPT_FILE_SIZE_INVALID'
  | 'MANUSCRIPT_TEXT_INVALID'
  | 'MANUSCRIPT_TIMELINE_INVALID'
  | 'MANUSCRIPT_CUE_INVALID'
  | 'MANUSCRIPT_ASSET_UNAVAILABLE'
  | 'MANUSCRIPT_ASSET_VERSION_UNAVAILABLE'
  | 'MANUSCRIPT_ASSET_UNSUPPORTED'
  | 'MANUSCRIPT_TIMING_INVALID'
  | 'MANUSCRIPT_INSERTION_TIME_EXCEEDED'
  | 'MANUSCRIPT_INSERTION_OVERLAP'
  | 'MANUSCRIPT_INSERTION_LABEL_INVALID'
  | 'MANUSCRIPT_ALREADY_INITIALIZED'
  | 'MANUSCRIPT_NOT_INITIALIZED'
  | 'MANUSCRIPT_REVISION_STALE'
  | 'MANUSCRIPT_REVISION_CONFLICT'
  | 'MANUSCRIPT_REVISION_NOT_FOUND'
  | 'MANUSCRIPT_DATABASE_NOT_CONFIGURED'

export class ManuscriptError extends Error {
  override readonly name = 'ManuscriptError'
  readonly code: ManuscriptErrorCode

  constructor(code: ManuscriptErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type ManuscriptFailure = { status: number; message: string }

export const MANUSCRIPT_FAILURES: Readonly<Record<ManuscriptErrorCode, ManuscriptFailure>> = {
  MANUSCRIPT_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  MANUSCRIPT_WORKBENCH_FORBIDDEN: { status: 403, message: '原稿校对仅属于 CY 工作台' },
  MANUSCRIPT_FILE_SIZE_INVALID: { status: 422, message: '文案文件为空或超过 12 MB。' },
  MANUSCRIPT_TEXT_INVALID: { status: 422, message: '请提供有文字的文案，每条最多 4 万字。' },
  MANUSCRIPT_TIMELINE_INVALID: { status: 422, message: '时间线参数不合法' },
  MANUSCRIPT_CUE_INVALID: { status: 422, message: '校对字幕不合法' },
  MANUSCRIPT_ASSET_UNAVAILABLE: { status: 404, message: '素材不存在或无权访问' },
  MANUSCRIPT_ASSET_VERSION_UNAVAILABLE: { status: 404, message: '素材版本不存在或无权访问' },
  MANUSCRIPT_ASSET_UNSUPPORTED: { status: 422, message: '插图素材仅支持图片' },
  MANUSCRIPT_TIMING_INVALID: { status: 422, message: '截图时间无效。' },
  MANUSCRIPT_INSERTION_TIME_EXCEEDED: {
    status: 422,
    message: '截图时间超过配音时长，请修改后再生成。',
  },
  MANUSCRIPT_INSERTION_OVERLAP: { status: 422, message: '插图时段不能重叠。' },
  MANUSCRIPT_INSERTION_LABEL_INVALID: { status: 422, message: '图片说明最多 32 个字。' },
  MANUSCRIPT_ALREADY_INITIALIZED: { status: 409, message: '原稿校对已初始化。' },
  MANUSCRIPT_NOT_INITIALIZED: { status: 409, message: '原稿校对尚未初始化。' },
  MANUSCRIPT_REVISION_STALE: { status: 409, message: '原稿已更新，请重新打开后修改。' },
  MANUSCRIPT_REVISION_CONFLICT: { status: 409, message: '原稿修订已变化，请刷新后重试。' },
  MANUSCRIPT_REVISION_NOT_FOUND: { status: 404, message: '原稿修订不存在或无权访问' },
  MANUSCRIPT_DATABASE_NOT_CONFIGURED: { status: 503, message: '原稿校对未配置数据库连接' },
}
