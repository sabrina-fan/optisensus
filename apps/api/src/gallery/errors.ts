export type GalleryErrorCode =
  | 'INVALID_GALLERY_INPUT'
  | 'GALLERY_WORKBENCH_FORBIDDEN'
  | 'GALLERY_ENTRY_NOT_FOUND'
  | 'GALLERY_ENTRY_CONFLICT'
  | 'GALLERY_REFERENCE_UNAVAILABLE'
  | 'GALLERY_UNAUTHORIZED'
  | 'GALLERY_MEDIA_NOT_FOUND'
  | 'HISTORY_NOT_FOUND'
  | 'HISTORY_FOOTAGE_DELETED'
  | 'HISTORY_UNAUTHORIZED'
  | 'TEMPLATE_UNAUTHORIZED'
  | 'TEMPLATE_PRESENTATION_INVALID'
  | 'GALLERY_TASK_NOT_FOUND'

export type GalleryFailure = { status: number; message: string }

export const GALLERY_FAILURES: Readonly<Record<GalleryErrorCode, GalleryFailure>> = {
  INVALID_GALLERY_INPUT: { status: 400, message: '请求参数不合法' },
  GALLERY_WORKBENCH_FORBIDDEN: { status: 403, message: '风格图鉴仅属于 CY 工作台' },
  GALLERY_ENTRY_NOT_FOUND: { status: 404, message: '图鉴条目不存在或无权访问' },
  GALLERY_ENTRY_CONFLICT: { status: 409, message: '同一范围内已存在相同编号的图鉴条目' },
  GALLERY_REFERENCE_UNAVAILABLE: {
    status: 400,
    message: '此条目没有可用的原库参考片，本地演示不能代替原库风格。',
  },
  GALLERY_UNAUTHORIZED: { status: 403, message: '该图鉴条目未授权或授权已过期，不能引用。' },
  GALLERY_MEDIA_NOT_FOUND: { status: 404, message: '找不到已登记的图鉴素材' },
  HISTORY_NOT_FOUND: { status: 404, message: '该版本的历史成片不存在，请重新选择' },
  HISTORY_FOOTAGE_DELETED: {
    status: 409,
    message: '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
  },
  HISTORY_UNAUTHORIZED: { status: 403, message: '该历史成片未授权或授权已过期，不能引用。' },
  TEMPLATE_UNAUTHORIZED: { status: 403, message: '模板未授权或授权已过期，不能引用。' },
  TEMPLATE_PRESENTATION_INVALID: { status: 409, message: '模板快照不是可用的 CY 风格模板' },
  GALLERY_TASK_NOT_FOUND: { status: 404, message: '风格任务不存在或无权访问' },
}

export class GalleryError extends Error {
  readonly code: GalleryErrorCode

  constructor(code: GalleryErrorCode, message?: string) {
    super(message ?? GALLERY_FAILURES[code].message)
    this.name = 'GalleryError'
    this.code = code
  }
}
