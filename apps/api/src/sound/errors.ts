export type SoundErrorCode =
  | 'SOUND_INVALID_INPUT'
  | 'SOUND_WORKBENCH_FORBIDDEN'
  | 'SOUND_EDITOR_NOT_INITIALIZED'
  | 'SOUND_EDITOR_STALE'
  | 'SOUND_REVISION_STALE'
  | 'SOUND_REVISION_CONFLICT'
  | 'SOUND_REVISION_NOT_FOUND'
  | 'SOUND_EXPORT_NOT_FOUND'
  | 'SOUND_ASSET_UNAVAILABLE'
  | 'SOUND_ASSET_VERSION_UNAVAILABLE'
  | 'SOUND_ASSET_UNSUPPORTED'
  | 'SOUND_ASSET_INVALID'
  | 'SOUND_LICENSE_REJECTED'
  | 'SOUND_PLAN_INVALID'
  | 'SOUND_MEDIA_INVALID'
  | 'SOUND_VOICE_MISSING'
  | 'SOUND_INPUT_DOWNLOAD_FAILED'
  | 'SOUND_OUTPUT_DOWNLOAD_FAILED'
  | 'SOUND_INPUT_MISMATCH'
  | 'SOUND_OUTPUT_UPLOAD_FAILED'
  | 'SOUND_OUTPUT_VERSION_MISMATCH'
  | 'SOUND_OUTPUT_INVALID'
  | 'SOUND_RENDER_FAILED'
  | 'SOUND_PLATFORM_RESPONSE_INVALID'
  | 'SOUND_DATABASE_NOT_CONFIGURED'

export class SoundError extends Error {
  override readonly name = 'SoundError'
  readonly code: SoundErrorCode

  constructor(code: SoundErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type SoundFailure = { status: number; message: string }
const failure = (status: number, message: string): SoundFailure => ({ status, message })

export const SOUND_FAILURES: Readonly<Record<SoundErrorCode, SoundFailure>> = {
  SOUND_INVALID_INPUT: failure(400, '请求参数不合法'),
  SOUND_WORKBENCH_FORBIDDEN: failure(403, '动作音效与配乐仅属于 CY 工作台'),
  SOUND_EDITOR_NOT_INITIALIZED: failure(409, '工程时间线尚未初始化。'),
  SOUND_EDITOR_STALE: failure(409, '工程已更新，请重新核对音效方案。'),
  SOUND_REVISION_STALE: failure(409, '音效修订已变化，请刷新后重试。'),
  SOUND_REVISION_CONFLICT: failure(409, '音效修订已变化，请刷新后重试。'),
  SOUND_REVISION_NOT_FOUND: failure(404, '音效修订不存在或无权访问'),
  SOUND_EXPORT_NOT_FOUND: failure(404, '混音导出不存在或无权访问'),
  SOUND_ASSET_UNAVAILABLE: failure(404, '素材不存在或无权访问'),
  SOUND_ASSET_VERSION_UNAVAILABLE: failure(404, '素材版本不存在或无权访问'),
  SOUND_ASSET_UNSUPPORTED: failure(422, '外部音效仅支持音频素材。'),
  SOUND_ASSET_INVALID: failure(422, '外部音效登记或动作点不合法'),
  SOUND_LICENSE_REJECTED: failure(403, '音效素材未获授权，不能进入成片。'),
  SOUND_PLAN_INVALID: failure(409, '音效方案校验失败，不能用于导出。'),
  SOUND_MEDIA_INVALID: failure(422, '源视频或音频无法用于混音。'),
  SOUND_VOICE_MISSING: failure(422, '源视频缺少口播音轨，无法保留完整口播。'),
  SOUND_INPUT_DOWNLOAD_FAILED: failure(502, '无法读取混音源素材'),
  SOUND_OUTPUT_DOWNLOAD_FAILED: failure(502, '无法读取混音导出结果'),
  SOUND_INPUT_MISMATCH: failure(422, '混音源素材与方案记录不一致'),
  SOUND_OUTPUT_UPLOAD_FAILED: failure(502, '混音导出结果保存失败'),
  SOUND_OUTPUT_VERSION_MISMATCH: failure(502, '混音输出结果与导出清单不一致'),
  SOUND_OUTPUT_INVALID: failure(422, '混音输出校验失败'),
  SOUND_RENDER_FAILED: failure(422, '音效混音失败'),
  SOUND_PLATFORM_RESPONSE_INVALID: failure(502, '中台响应异常，请稍后重试'),
  SOUND_DATABASE_NOT_CONFIGURED: failure(503, '动作音效与配乐未配置数据库连接'),
}
