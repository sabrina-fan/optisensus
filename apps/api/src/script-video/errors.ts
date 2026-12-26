export type ScriptVideoErrorCode =
  | 'SCRIPT_VIDEO_INVALID_INPUT'
  | 'SCRIPT_VIDEO_WORKBENCH_FORBIDDEN'
  | 'SCRIPT_VIDEO_EXAMPLE_NOT_FOUND'
  | 'SCRIPT_VIDEO_COPY_NOT_FOUND'
  | 'SCRIPT_VIDEO_VERSION_CONFLICT'
  | 'SCRIPT_VIDEO_REQUEST_CONFLICT'
  | 'SCRIPT_VIDEO_SECONDS_INVALID'
  | 'SCRIPT_VIDEO_ROWS_EMPTY'
  | 'SCRIPT_VIDEO_WORKFLOW_UNRESOLVED'
  | 'SCRIPT_VIDEO_MODEL_REQUIRED'
  | 'SCRIPT_VIDEO_STOP_UNAVAILABLE'
  | 'SCRIPT_VIDEO_TASK_NOT_RETRYABLE'
  | 'SCRIPT_VIDEO_RENDER_NOT_FOUND'
  | 'SCRIPT_VIDEO_RENDER_REQUEST_CONFLICT'
  | 'SCRIPT_VIDEO_RENDER_NOT_RETRYABLE'
  | 'SCRIPT_VIDEO_RENDER_FAILED'
  | 'SCRIPT_VIDEO_ARCHIVE_NOT_READY'
  | 'SCRIPT_VIDEO_PLATFORM_FAILED'
  | 'SCRIPT_VIDEO_DATABASE_NOT_CONFIGURED'

export class ScriptVideoError extends Error {
  override readonly name = 'ScriptVideoError'
  readonly code: ScriptVideoErrorCode

  constructor(code: ScriptVideoErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export type ScriptVideoFailure = { status: number; message: string }

export const SCRIPT_VIDEO_FAILURES: Readonly<Record<ScriptVideoErrorCode, ScriptVideoFailure>> = {
  SCRIPT_VIDEO_INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  SCRIPT_VIDEO_WORKBENCH_FORBIDDEN: { status: 403, message: '脚本视频仅属于 IC 工作台' },
  SCRIPT_VIDEO_EXAMPLE_NOT_FOUND: { status: 404, message: '示例不存在或不可用' },
  SCRIPT_VIDEO_COPY_NOT_FOUND: { status: 404, message: '脚本副本不存在或无权访问' },
  SCRIPT_VIDEO_VERSION_CONFLICT: { status: 409, message: '副本已被更新，请刷新后再试' },
  SCRIPT_VIDEO_REQUEST_CONFLICT: { status: 409, message: '请求标识与已有副本冲突' },
  SCRIPT_VIDEO_SECONDS_INVALID: { status: 422, message: '请填写 4 到 30 之间的整数秒数。' },
  SCRIPT_VIDEO_ROWS_EMPTY: { status: 422, message: '请先填写至少一条文案' },
  SCRIPT_VIDEO_WORKFLOW_UNRESOLVED: {
    status: 422,
    message: '无法确认视频工作流版本，已停止生成，请检查工作流配置',
  },
  SCRIPT_VIDEO_MODEL_REQUIRED: { status: 422, message: '开启 AI 分镜或自动生成需要选择模型配置' },
  SCRIPT_VIDEO_STOP_UNAVAILABLE: { status: 409, message: '当前没有可停止的分镜，请刷新任务状态' },
  SCRIPT_VIDEO_TASK_NOT_RETRYABLE: { status: 409, message: '当前任务没有可重试的失败项' },
  SCRIPT_VIDEO_RENDER_NOT_FOUND: { status: 404, message: '渲染记录不存在或无权访问' },
  SCRIPT_VIDEO_RENDER_REQUEST_CONFLICT: { status: 409, message: '渲染请求标识与已有记录冲突' },
  SCRIPT_VIDEO_RENDER_NOT_RETRYABLE: { status: 409, message: '当前渲染记录不可重试' },
  SCRIPT_VIDEO_RENDER_FAILED: { status: 502, message: '隔离渲染失败，请稍后重试' },
  SCRIPT_VIDEO_ARCHIVE_NOT_READY: { status: 409, message: '请先生成可归档的渲染结果' },
  SCRIPT_VIDEO_PLATFORM_FAILED: { status: 502, message: '平台存储服务异常，请稍后重试' },
  SCRIPT_VIDEO_DATABASE_NOT_CONFIGURED: { status: 503, message: '脚本视频未配置数据库连接' },
}
