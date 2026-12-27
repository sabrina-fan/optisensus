export type AnimationErrorCode =
  | 'ANIMATION_SPOKEN_CONFLICT'
  | 'ANIMATION_INVALID_INPUT'
  | 'ANIMATION_WORKBENCH_FORBIDDEN'
  | 'ANIMATION_RECIPE_FORBIDDEN'
  | 'ANIMATION_TEMPLATE_INVALID'
  | 'ANIMATION_TEMPLATE_NOT_FOUND'
  | 'ANIMATION_TEMPLATE_RETIRED'
  | 'ANIMATION_ASSET_UNAVAILABLE'
  | 'ANIMATION_ASSET_VERSION_UNAVAILABLE'
  | 'ANIMATION_ASSET_UNSUPPORTED'
  | 'ANIMATION_ASSET_TOO_LARGE'
  | 'ANIMATION_TIMELINE_INVALID'
  | 'ANIMATION_SNAPSHOT_NOT_FOUND'
  | 'ANIMATION_SNAPSHOT_INVALID'
  | 'ANIMATION_RENDER_NOT_FOUND'
  | 'ANIMATION_RENDERS_INCOMPLETE'
  | 'ANIMATION_RESULT_MISMATCH'
  | 'ANIMATION_INPUT_DOWNLOAD_FAILED'
  | 'ANIMATION_OUTPUT_DOWNLOAD_FAILED'
  | 'ANIMATION_INPUT_MISMATCH'
  | 'ANIMATION_OUTPUT_UPLOAD_FAILED'
  | 'ANIMATION_OUTPUT_VERSION_MISMATCH'
  | 'ANIMATION_RENDER_FAILED'
  | 'ANIMATION_PLATFORM_RESPONSE_INVALID'
  | 'ANIMATION_DATABASE_NOT_CONFIGURED'

export class AnimationError extends Error {
  override readonly name = 'AnimationError'
  readonly code: AnimationErrorCode

  constructor(code: AnimationErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type AnimationFailure = { status: number; message: string }

export const ANIMATION_FAILURES: Readonly<Record<AnimationErrorCode, AnimationFailure>> = {
  ANIMATION_SPOKEN_CONFLICT: { status: 409, message: '原片、底稿或工程已变更' },
  ANIMATION_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  ANIMATION_WORKBENCH_FORBIDDEN: { status: 403, message: '代码动画仅属于 CY 工作台' },
  ANIMATION_RECIPE_FORBIDDEN: { status: 403, message: '动画配方未获授权' },
  ANIMATION_TEMPLATE_INVALID: { status: 422, message: '模板内容不符合动画配方模板约定' },
  ANIMATION_TEMPLATE_NOT_FOUND: { status: 404, message: '模板或版本不存在或无权访问' },
  ANIMATION_TEMPLATE_RETIRED: { status: 409, message: '模板已停用，不能用于新动画快照' },
  ANIMATION_ASSET_UNAVAILABLE: { status: 404, message: '素材不存在或无权访问' },
  ANIMATION_ASSET_VERSION_UNAVAILABLE: { status: 404, message: '素材版本不存在或无权访问' },
  ANIMATION_ASSET_UNSUPPORTED: { status: 422, message: '动画素材仅支持 PNG 或 JPEG 图片' },
  ANIMATION_ASSET_TOO_LARGE: { status: 422, message: '素材超过动画渲染大小上限' },
  ANIMATION_TIMELINE_INVALID: { status: 422, message: '动画时间线参数不合法' },
  ANIMATION_SNAPSHOT_NOT_FOUND: { status: 404, message: '动画快照不存在或无权访问' },
  ANIMATION_SNAPSHOT_INVALID: { status: 409, message: '动画快照校验失败，不能用于渲染' },
  ANIMATION_RENDER_NOT_FOUND: { status: 404, message: '动画渲染结果不存在或无权访问' },
  ANIMATION_RENDERS_INCOMPLETE: {
    status: 409,
    message: '预览与正式渲染尚未全部完成，无法核对一致性',
  },
  ANIMATION_RESULT_MISMATCH: { status: 422, message: '动画渲染结果与快照不一致' },
  ANIMATION_INPUT_DOWNLOAD_FAILED: { status: 502, message: '无法读取动画源素材' },
  ANIMATION_OUTPUT_DOWNLOAD_FAILED: { status: 502, message: '无法读取动画渲染结果' },
  ANIMATION_INPUT_MISMATCH: { status: 422, message: '动画源素材与快照记录不一致' },
  ANIMATION_OUTPUT_UPLOAD_FAILED: { status: 502, message: '动画渲染结果保存失败' },
  ANIMATION_OUTPUT_VERSION_MISMATCH: { status: 502, message: '动画输出结果与渲染清单不一致' },
  ANIMATION_RENDER_FAILED: { status: 422, message: '动画渲染失败' },
  ANIMATION_PLATFORM_RESPONSE_INVALID: { status: 502, message: '中台响应异常，请稍后重试' },
  ANIMATION_DATABASE_NOT_CONFIGURED: { status: 503, message: '代码动画未配置数据库连接' },
}
