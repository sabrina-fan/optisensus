import { EditorError, type EditorErrorCode } from './editor/errors.js'
import type { EditorScope } from './editor/types.js'
import type { LibraryRoute } from './library-http-support.js'

export type EditorRoute = LibraryRoute & { signal?: AbortSignal }

export type EditorHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
}

export type EditorFailure = { status: number; message: string; reason: string }

export const editorFailureByCode: Readonly<Record<EditorErrorCode, EditorFailure>> = {
  EDITOR_INVALID_INPUT: { status: 400, message: '请求参数不合法', reason: 'editor_invalid_input' },
  EDITOR_WORKBENCH_FORBIDDEN: {
    status: 403,
    message: '工程剪辑仅属于 CY 工作台',
    reason: 'editor_workbench_forbidden',
  },
  EDITOR_ASSET_UNAVAILABLE: {
    status: 404,
    message: '素材不存在或无权访问',
    reason: 'editor_asset_unavailable',
  },
  EDITOR_ASSET_VERSION_UNAVAILABLE: {
    status: 404,
    message: '素材版本不存在或无权访问',
    reason: 'editor_asset_version_unavailable',
  },
  EDITOR_SOURCE_UNSUPPORTED: {
    status: 422,
    message: '工程源素材仅支持视频。',
    reason: 'editor_source_unsupported',
  },
  EDITOR_ASSET_UNSUPPORTED: {
    status: 422,
    message: '仅支持图片或视频素材。',
    reason: 'editor_asset_unsupported',
  },
  EDITOR_REPLACEMENT_INVALID: {
    status: 400,
    message: '替换范围不合法',
    reason: 'editor_replacement_invalid',
  },
  EDITOR_REPLACEMENT_OVERLAP: {
    status: 400,
    message: '同一元素的修改时段不能重叠。',
    reason: 'editor_replacement_overlap',
  },
  EDITOR_REPLACEMENT_ASSET_INVALID: {
    status: 422,
    message: '替换选段不适用于该素材。',
    reason: 'editor_replacement_asset_invalid',
  },
  EDITOR_SUBTITLE_INVALID: {
    status: 400,
    message: '字幕时间或文本不合法',
    reason: 'editor_subtitle_invalid',
  },
  EDITOR_SUBTITLE_DUPLICATE: {
    status: 400,
    message: '字幕编号不能重复',
    reason: 'editor_subtitle_duplicate',
  },
  EDITOR_ALREADY_INITIALIZED: {
    status: 409,
    message: '工程时间线已初始化。',
    reason: 'editor_already_initialized',
  },
  EDITOR_NOT_INITIALIZED: {
    status: 409,
    message: '工程时间线尚未初始化。',
    reason: 'editor_not_initialized',
  },
  EDITOR_REVISION_STALE: {
    status: 409,
    message: '工程已更新，请重新打开后修改。',
    reason: 'editor_revision_stale',
  },
  EDITOR_PROJECT_STALE: {
    status: 409,
    message: '工程版本已变化，请重新加载后修改。',
    reason: 'editor_project_stale',
  },
  EDITOR_REVISION_CONFLICT: {
    status: 409,
    message: '工程修订已变化，请刷新后重试。',
    reason: 'editor_revision_conflict',
  },
  EDITOR_REVISION_NOT_FOUND: {
    status: 404,
    message: '工程修订不存在或无权访问',
    reason: 'editor_revision_not_found',
  },
  EDITOR_PAUSE_TRIM_INVALID: {
    status: 400,
    message: '停顿剪辑请求不合法',
    reason: 'editor_pause_trim_invalid',
  },
  EDITOR_PAUSE_TRIM_NOT_FOUND: {
    status: 404,
    message: '停顿分析结果不存在或已失效，请重新分析。',
    reason: 'editor_pause_trim_not_found',
  },
  EDITOR_PAUSE_TRIM_UNCERTAIN: {
    status: 422,
    message: '该停顿区间存在不确定因素，未确认前不能应用。',
    reason: 'editor_pause_trim_uncertain',
  },
  EDITOR_PAUSE_TRIM_OVERLAP: {
    status: 422,
    message: '停顿剪辑点与字幕或素材替换时段重叠。',
    reason: 'editor_pause_trim_overlap',
  },
  EDITOR_PAUSE_ANALYSIS_FAILED: {
    status: 502,
    message: '停顿分析未完成，请稍后重试。',
    reason: 'editor_pause_analysis_failed',
  },
  EDITOR_DATABASE_NOT_CONFIGURED: {
    status: 503,
    message: '工程剪辑未配置数据库连接',
    reason: 'editor_database_not_configured',
  },
}

export function editorScopeOf(scope: EditorHttpScope): EditorScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function staleRevisionError(): EditorError {
  return new EditorError('EDITOR_REVISION_STALE', '工程已更新，请重新打开后修改。')
}
