export type PopostErrorCode =
  | 'POPOST_INVALID_INPUT'
  | 'POPOST_WORKBENCH_FORBIDDEN'
  | 'POPOST_PROJECT_NOT_FOUND'
  | 'POPOST_VERSION_CONFLICT'
  | 'POPOST_REQUEST_CONFLICT'
  | 'POPOST_RENDER_NOT_FOUND'
  | 'POPOST_RENDER_REQUEST_CONFLICT'
  | 'POPOST_RENDER_NOT_RETRYABLE'
  | 'POPOST_RENDER_NOT_READY'
  | 'POPOST_LICENSE_BLOCKED'
  | 'POPOST_FONT_UNAVAILABLE'
  | 'POPOST_NARRATION_TOO_LONG'
  | 'POPOST_NARRATION_EMPTY'
  | 'POPOST_MEDIA_TOO_SHORT'
  | 'POPOST_MEDIA_INVALID'
  | 'POPOST_VOICE_UNAVAILABLE'
  | 'POPOST_SPEECH_FAILED'
  | 'POPOST_RENDER_FAILED'
  | 'POPOST_TIMEOUT'
  | 'POPOST_PLATFORM_FAILED'
  | 'POPOST_DATABASE_NOT_CONFIGURED'

export class PopostError extends Error {
  override readonly name = 'PopostError'
  readonly code: PopostErrorCode

  constructor(code: PopostErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type PopostFailure = { status: number; message: string }

export const POPOST_FAILURES: Readonly<Record<PopostErrorCode, PopostFailure>> = {
  POPOST_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  POPOST_WORKBENCH_FORBIDDEN: { status: 403, message: '场景创作仅属于 IC 工作台' },
  POPOST_PROJECT_NOT_FOUND: { status: 404, message: '场景工程不存在或无权访问' },
  POPOST_VERSION_CONFLICT: { status: 409, message: '工程已被更新，请刷新后再试' },
  POPOST_REQUEST_CONFLICT: { status: 409, message: '请求标识与已有工程或记录冲突' },
  POPOST_RENDER_NOT_FOUND: { status: 404, message: '渲染记录不存在或无权访问' },
  POPOST_RENDER_REQUEST_CONFLICT: { status: 409, message: '渲染请求标识与已有记录冲突' },
  POPOST_RENDER_NOT_RETRYABLE: { status: 409, message: '当前渲染记录不可重试' },
  POPOST_RENDER_NOT_READY: { status: 409, message: '请先完成成功的渲染结果' },
  POPOST_LICENSE_BLOCKED: { status: 403, message: '渲染引擎许可未放行，禁止执行' },
  POPOST_FONT_UNAVAILABLE: { status: 422, message: '字体未获准用于渲染' },
  POPOST_NARRATION_TOO_LONG: { status: 422, message: '旁白超过 30 秒，请拆分为多个镜头' },
  POPOST_NARRATION_EMPTY: { status: 422, message: '旁白为空，请填写旁白或正文' },
  POPOST_MEDIA_TOO_SHORT: { status: 422, message: '视频短于所需镜头时长，请缩短分镜或更换素材' },
  POPOST_MEDIA_INVALID: { status: 422, message: '素材无法读取或不支持该格式' },
  POPOST_VOICE_UNAVAILABLE: { status: 403, message: '音色不可用或未授权，未替换为系统语音' },
  POPOST_SPEECH_FAILED: { status: 502, message: '授权语音合成失败，请稍后重试' },
  POPOST_RENDER_FAILED: { status: 502, message: '沙箱渲染失败，请稍后重试' },
  POPOST_TIMEOUT: { status: 504, message: '渲染超时，请缩短内容后重试' },
  POPOST_PLATFORM_FAILED: { status: 502, message: '平台存储服务异常，请稍后重试' },
  POPOST_DATABASE_NOT_CONFIGURED: { status: 503, message: '场景创作未配置数据库连接' },
}
