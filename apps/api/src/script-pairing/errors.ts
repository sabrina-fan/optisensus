export type ScriptPairingErrorCode =
  | 'SCRIPT_PAIRING_INVALID_INPUT'
  | 'SCRIPT_PAIRING_WORKBENCH_FORBIDDEN'
  | 'SCRIPT_PAIRING_VIDEO_NOT_FOUND'
  | 'SCRIPT_PAIRING_VIDEO_DUPLICATE'
  | 'SCRIPT_PAIRING_VIDEO_UNSUPPORTED'
  | 'SCRIPT_PAIRING_ASSET_UNAVAILABLE'
  | 'SCRIPT_PAIRING_ASSET_VERSION_UNAVAILABLE'
  | 'SCRIPT_PAIRING_SCRIPT_NOT_FOUND'
  | 'SCRIPT_PAIRING_SCRIPT_DUPLICATE'
  | 'SCRIPT_PAIRING_SCRIPT_UNSUPPORTED'
  | 'SCRIPT_PAIRING_SCRIPT_IN_USE'
  | 'SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE'
  | 'SCRIPT_PAIRING_DRAFT_CONFLICT'
  | 'SCRIPT_PAIRING_HAS_SCRIPT'
  | 'SCRIPT_PAIRING_CHOICE_AMBIGUOUS'
  | 'SCRIPT_PAIRING_DRAFT_NOT_FOUND'
  | 'SCRIPT_PAIRING_DRAFT_NOT_READY'
  | 'SCRIPT_PAIRING_CORRECTION_INVALID'
  | 'SCRIPT_PAIRING_PLATFORM_RESPONSE_INVALID'
  | 'SCRIPT_PAIRING_DATABASE_NOT_CONFIGURED'

export class ScriptPairingError extends Error {
  override readonly name = 'ScriptPairingError'
  readonly code: ScriptPairingErrorCode

  constructor(code: ScriptPairingErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const SCRIPT_PAIRING_FAILURES: Readonly<
  Record<ScriptPairingErrorCode, { status: number; message: string }>
> = {
  SCRIPT_PAIRING_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  SCRIPT_PAIRING_WORKBENCH_FORBIDDEN: { status: 403, message: '原片配稿仅属于 CY 工作台' },
  SCRIPT_PAIRING_VIDEO_NOT_FOUND: { status: 404, message: '原片不存在或无权访问' },
  SCRIPT_PAIRING_VIDEO_DUPLICATE: { status: 409, message: '同名原片已存在，不会静默覆盖。' },
  SCRIPT_PAIRING_VIDEO_UNSUPPORTED: {
    status: 422,
    message: '原片仅支持 MP4、MOV、MKV、M4V 或 WEBM。',
  },
  SCRIPT_PAIRING_ASSET_UNAVAILABLE: { status: 404, message: '素材不存在或无权访问' },
  SCRIPT_PAIRING_ASSET_VERSION_UNAVAILABLE: { status: 404, message: '素材版本不存在或无权访问' },
  SCRIPT_PAIRING_SCRIPT_NOT_FOUND: { status: 404, message: '文案不存在或无权访问' },
  SCRIPT_PAIRING_SCRIPT_DUPLICATE: { status: 409, message: '同名文案已存在，不会静默覆盖。' },
  SCRIPT_PAIRING_SCRIPT_UNSUPPORTED: { status: 422, message: '文案仅支持 TXT 或 MD。' },
  SCRIPT_PAIRING_SCRIPT_IN_USE: {
    status: 409,
    message: '该文案已被原片选择，请先改选或不使用文案。',
  },
  SCRIPT_PAIRING_CHOICE_SCRIPT_UNAVAILABLE: { status: 404, message: '所选文案不存在或无权访问' },
  SCRIPT_PAIRING_DRAFT_CONFLICT: { status: 409, message: '原片已有其他配置的转写，请刷新查看已有底稿。' },
  SCRIPT_PAIRING_HAS_SCRIPT: { status: 409, message: '当前原片已配对文案，无需生成转写底稿。' },
  SCRIPT_PAIRING_CHOICE_AMBIGUOUS: {
    status: 409,
    message: '同名文案存在多份，请先选择文案或不使用文案。',
  },
  SCRIPT_PAIRING_DRAFT_NOT_FOUND: { status: 404, message: '尚未提交转写任务' },
  SCRIPT_PAIRING_DRAFT_NOT_READY: { status: 409, message: '底稿尚未生成，请先刷新底稿。' },
  SCRIPT_PAIRING_CORRECTION_INVALID: { status: 422, message: '校订内容与原底稿不一致' },
  SCRIPT_PAIRING_PLATFORM_RESPONSE_INVALID: { status: 502, message: '中台响应异常，请稍后重试' },
  SCRIPT_PAIRING_DATABASE_NOT_CONFIGURED: {
    status: 503,
    message: '原片配稿未配置数据库连接',
  },
}
