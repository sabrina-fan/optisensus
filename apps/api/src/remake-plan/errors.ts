export type RemakePlanErrorCode =
  | 'REMAKE_PLAN_INVALID_INPUT'
  | 'REMAKE_WORKBENCH_FORBIDDEN'
  | 'REMAKE_PLAN_NOT_FOUND'
  | 'REMAKE_REFERENCE_NOT_FOUND'
  | 'REMAKE_PLAN_VERSION_CONFLICT'
  | 'REMAKE_PLAN_REQUEST_CONFLICT'
  | 'REMAKE_PLAN_RUN_NOT_FOUND'
  | 'REMAKE_PLAN_RUN_REQUEST_CONFLICT'
  | 'REMAKE_PLAN_RUN_NOT_RETRYABLE'
  | 'REMAKE_PLAN_RUN_NOT_CANCELLABLE'
  | 'REMAKE_PLAN_RUN_NOT_READY'
  | 'REMAKE_PLAN_ANALYSIS_PENDING'
  | 'REMAKE_PLAN_ANALYSIS_CONFLICT'
  | 'REMAKE_DEPTH_REQUIRED'
  | 'REMAKE_DEPTH_NO_TRACK'
  | 'REMAKE_DEPTH_MISMATCH'
  | 'REMAKE_SHOT_NOT_FOUND'
  | 'REMAKE_SOURCE_UNAVAILABLE'
  | 'REMAKE_SOURCE_INDETERMINATE'
  | 'REMAKE_MEDIA_INVALID'
  | 'REMAKE_MEDIA_TOO_SHORT'
  | 'POPOST_LICENSE_BLOCKED'
  | 'POPOST_FONT_UNAVAILABLE'
  | 'REMAKE_PLAN_CANCELLED'
  | 'REMAKE_PLAN_RENDER_FAILED'
  | 'REMAKE_PLAN_TIMEOUT'
  | 'REMAKE_PLAN_PLATFORM_FAILED'
  | 'REMAKE_PLAN_ANALYSIS_FAILED'
  | 'REMAKE_NOT_CONFIGURED'

export class RemakePlanError extends Error {
  override readonly name = 'RemakePlanError'
  readonly code: RemakePlanErrorCode

  constructor(code: RemakePlanErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const REMAKE_PLAN_FAILURES: Readonly<
  Record<RemakePlanErrorCode, { readonly status: number; readonly message: string }>
> = {
  REMAKE_PLAN_INVALID_INPUT: { status: 400, message: '复刻计划参数不合法' },
  REMAKE_WORKBENCH_FORBIDDEN: { status: 403, message: '视频复刻仅属于无限画布工作台' },
  REMAKE_PLAN_NOT_FOUND: { status: 404, message: '复刻计划不存在或无权访问' },
  REMAKE_REFERENCE_NOT_FOUND: { status: 404, message: '参考片不存在或无权访问' },
  REMAKE_PLAN_VERSION_CONFLICT: { status: 409, message: '复刻计划已更新，请刷新后再试' },
  REMAKE_PLAN_REQUEST_CONFLICT: { status: 409, message: '请求标识与已有复刻计划冲突' },
  REMAKE_PLAN_RUN_NOT_FOUND: { status: 404, message: '复刻运行记录不存在或无权访问' },
  REMAKE_PLAN_RUN_REQUEST_CONFLICT: { status: 409, message: '运行请求标识与已有记录冲突' },
  REMAKE_PLAN_RUN_NOT_RETRYABLE: { status: 409, message: '当前运行记录不可恢复重试' },
  REMAKE_PLAN_RUN_NOT_CANCELLABLE: { status: 409, message: '当前运行记录不可取消' },
  REMAKE_PLAN_RUN_NOT_READY: { status: 409, message: '请先完成成功的预览或导出结果' },
  REMAKE_PLAN_ANALYSIS_PENDING: { status: 503, message: '分析受理结果待确认，请按原请求继续查询' },
  REMAKE_PLAN_ANALYSIS_CONFLICT: { status: 409, message: '当前分析任务已变更，请刷新' },
  REMAKE_DEPTH_NO_TRACK: { status: 422, message: '没有可用于当前分镜的前景轨迹，无法执行深度复刻' },
  REMAKE_DEPTH_REQUIRED: { status: 422, message: '已要求深度辅助，但缺少有效深度结果' },
  REMAKE_DEPTH_MISMATCH: { status: 422, message: '深度任务与参考片或帧数不匹配' },
  REMAKE_SHOT_NOT_FOUND: { status: 404, message: '指定镜头不存在' },
  REMAKE_SOURCE_UNAVAILABLE: { status: 409, message: '参考片锁定源版本不可用' },
  REMAKE_SOURCE_INDETERMINATE: { status: 422, message: '参考片结束位置未确认' },
  REMAKE_MEDIA_INVALID: { status: 422, message: '媒体素材无法读取或不支持' },
  REMAKE_MEDIA_TOO_SHORT: { status: 422, message: '替换视频短于目标镜头时长' },
  POPOST_LICENSE_BLOCKED: { status: 403, message: '渲染引擎未获许可放行，禁止执行' },
  POPOST_FONT_UNAVAILABLE: { status: 422, message: '字体未获准用于渲染' },
  REMAKE_PLAN_CANCELLED: { status: 409, message: '复刻运行已取消' },
  REMAKE_PLAN_RENDER_FAILED: { status: 502, message: '复刻渲染失败，请稍后重试' },
  REMAKE_PLAN_TIMEOUT: { status: 504, message: '复刻渲染超时，请缩短内容后重试' },
  REMAKE_PLAN_PLATFORM_FAILED: { status: 502, message: '平台存储或网关服务异常' },
  REMAKE_PLAN_ANALYSIS_FAILED: { status: 502, message: '参考片分析失败，请稍后重试' },
  REMAKE_NOT_CONFIGURED: { status: 503, message: '视频复刻未配置数据库连接' },
}
