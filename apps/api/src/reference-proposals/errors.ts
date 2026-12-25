export type ReferenceErrorCode =
  | 'CY_REFERENCE_INVALID_INPUT'
  | 'CY_REFERENCE_WORKBENCH_FORBIDDEN'
  | 'CY_REFERENCE_ASSET_UNAVAILABLE'
  | 'CY_REFERENCE_ASSET_VERSION_UNAVAILABLE'
  | 'CY_REFERENCE_ASSET_UNSUPPORTED'
  | 'CY_REFERENCE_INTERVAL_INVALID'
  | 'CY_REFERENCE_INTERVAL_TOO_SHORT'
  | 'CY_REFERENCE_INTERVAL_OUT_OF_RANGE'
  | 'CY_REFERENCE_FRAME_PLAN_INVALID'
  | 'CY_REFERENCE_PROBE_UNAVAILABLE'
  | 'CY_REFERENCE_PROBE_FAILED'
  | 'CY_REFERENCE_PROBE_INVALID'
  | 'CY_REFERENCE_FRAME_BUSY'
  | 'CY_REFERENCE_FRAME_CONFLICT'
  | 'CY_REFERENCE_FRAME_FAILED'
  | 'CY_REFERENCE_FRAME_OUTPUT_INVALID'
  | 'CY_REFERENCE_FRAME_TIMEOUT'
  | 'CY_REFERENCE_PLAYBACK_UNAVAILABLE'
  | 'CY_REFERENCE_REQUEST_CONFLICT'
  | 'CY_REFERENCE_ANALYSIS_NOT_FOUND'
  | 'CY_REFERENCE_PROPOSAL_NOT_FOUND'
  | 'CY_REFERENCE_PROPOSAL_CONFLICT'
  | 'CY_REFERENCE_PROPOSAL_INVALID'
  | 'CY_REFERENCE_PROPOSAL_SOURCE_MISMATCH'
  | 'CY_REFERENCE_LAYOUT_UNAVAILABLE'
  | 'CY_REFERENCE_MODEL_FAILED'
  | 'CY_REFERENCE_MODEL_OUTPUT_INVALID'
  | 'CY_REFERENCE_DATABASE_NOT_CONFIGURED'

export class ReferenceError extends Error {
  override readonly name = 'ReferenceError'
  readonly code: ReferenceErrorCode

  constructor(code: ReferenceErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type ReferenceFailure = { status: number; message: string }

export const REFERENCE_FAILURES: Readonly<Record<ReferenceErrorCode, ReferenceFailure>> = {
  CY_REFERENCE_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  CY_REFERENCE_WORKBENCH_FORBIDDEN: { status: 403, message: '参考片研究仅属于 CY 工作台' },
  CY_REFERENCE_ASSET_UNAVAILABLE: { status: 404, message: '参考片不存在或无权访问' },
  CY_REFERENCE_ASSET_VERSION_UNAVAILABLE: { status: 404, message: '参考片版本不存在或无权访问' },
  CY_REFERENCE_ASSET_UNSUPPORTED: { status: 422, message: '参考片仅支持视频素材' },
  CY_REFERENCE_INTERVAL_INVALID: { status: 422, message: '分析区间起点和终点不合法' },
  CY_REFERENCE_INTERVAL_TOO_SHORT: { status: 422, message: '分析区间不能短于 0.35 秒' },
  CY_REFERENCE_INTERVAL_OUT_OF_RANGE: { status: 422, message: '分析区间超出参考片时长' },
  CY_REFERENCE_FRAME_PLAN_INVALID: { status: 422, message: '关键帧时间点超出分析区间' },
  CY_REFERENCE_PROBE_UNAVAILABLE: { status: 503, message: '无法探测参考片，请稍后重试' },
  CY_REFERENCE_PROBE_FAILED: { status: 502, message: '参考片探测失败' },
  CY_REFERENCE_PROBE_INVALID: { status: 502, message: '参考片探测结果与来源不一致' },
  CY_REFERENCE_FRAME_BUSY: { status: 503, message: '关键帧提取服务繁忙，请稍后重试' },
  CY_REFERENCE_FRAME_CONFLICT: { status: 409, message: '关键帧提取请求冲突，请重试' },
  CY_REFERENCE_FRAME_FAILED: { status: 502, message: '关键帧提取失败' },
  CY_REFERENCE_FRAME_OUTPUT_INVALID: { status: 502, message: '关键帧输出不符合要求' },
  CY_REFERENCE_FRAME_TIMEOUT: { status: 504, message: '关键帧提取超时，请稍后重试' },
  CY_REFERENCE_PLAYBACK_UNAVAILABLE: { status: 502, message: '关键帧播放授权不可用' },
  CY_REFERENCE_REQUEST_CONFLICT: { status: 409, message: '幂等键对应不同的参考片分析请求' },
  CY_REFERENCE_ANALYSIS_NOT_FOUND: { status: 404, message: '参考片分析不存在或无权访问' },
  CY_REFERENCE_PROPOSAL_NOT_FOUND: { status: 404, message: '风格提案不存在或无权访问' },
  CY_REFERENCE_PROPOSAL_CONFLICT: { status: 409, message: '风格提案已被更新，请刷新后重试' },
  CY_REFERENCE_PROPOSAL_INVALID: { status: 422, message: '风格提案内容不合法' },
  CY_REFERENCE_PROPOSAL_SOURCE_MISMATCH: {
    status: 409,
    message: '风格提案绑定的参考片来源与当前来源不一致，不能启用',
  },
  CY_REFERENCE_LAYOUT_UNAVAILABLE: { status: 409, message: '当前已有参考片，无参考排版提案不可用' },
  CY_REFERENCE_MODEL_FAILED: { status: 502, message: '风格提案模型调用失败' },
  CY_REFERENCE_MODEL_OUTPUT_INVALID: { status: 422, message: '模型输出不符合风格提案结构' },
  CY_REFERENCE_DATABASE_NOT_CONFIGURED: { status: 503, message: '参考片研究未配置数据库连接' },
}
