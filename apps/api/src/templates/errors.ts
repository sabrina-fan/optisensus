export type TemplateErrorCode =
  | 'TEMPLATE_UNAUTHORIZED'
  | 'INVALID_TEMPLATE_INPUT'
  | 'INVALID_TEMPLATE_SNAPSHOT'
  | 'TEMPLATE_KIND_MISMATCH'
  | 'TEMPLATE_NAME_CONFLICT'
  | 'TEMPLATE_NOT_FOUND'
  | 'TEMPLATE_RETIRED'
  | 'TEMPLATE_VERSION_CONFLICT'
  | 'TEMPLATE_VERSION_NOT_FOUND'

export class TemplateError extends Error {
  readonly code: TemplateErrorCode

  constructor(code: TemplateErrorCode, message: string) {
    super(message)
    this.name = 'TemplateError'
    this.code = code
  }
}

export const TEMPLATE_FAILURES: Readonly<Record<TemplateErrorCode, { status: number; message: string }>> = {
  TEMPLATE_UNAUTHORIZED: { status: 403, message: '模板未授权或授权已过期，不能引用。' },
  INVALID_TEMPLATE_INPUT: { status: 400, message: '请求参数不合法' },
  INVALID_TEMPLATE_SNAPSHOT: { status: 400, message: '模板快照须为有效 JSON' },
  TEMPLATE_KIND_MISMATCH: { status: 400, message: '模板类型与当前工作台不匹配' },
  TEMPLATE_NAME_CONFLICT: { status: 409, message: '存在同名的启用模板' },
  TEMPLATE_NOT_FOUND: { status: 404, message: '模板不存在或无权访问' },
  TEMPLATE_RETIRED: { status: 409, message: '模板已停用' },
  TEMPLATE_VERSION_CONFLICT: { status: 409, message: '模板版本已变化，请刷新后重试' },
  TEMPLATE_VERSION_NOT_FOUND: { status: 404, message: '模板版本不存在或无权访问' },
}
