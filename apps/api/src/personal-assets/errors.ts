export type PersonalAssetErrorCode =
  | 'PERSONAL_ASSET_INVALID_INPUT'
  | 'PERSONAL_ASSET_NOT_FOUND'
  | 'PERSONAL_ASSET_CONFLICT'
  | 'PERSONAL_ASSET_PACKAGE_INVALID'
  | 'PERSONAL_ASSET_PACKAGE_TOO_LARGE'
  | 'PERSONAL_ASSET_EXPORT_EMPTY'
  | 'PERSONAL_ASSET_FILE_INTEGRITY'
  | 'PERSONAL_ASSET_FORMAT_UNSUPPORTED'
  | 'PERSONAL_ASSET_STORAGE_FAILED'
  | 'PERSONAL_ASSET_VERSION_UNAVAILABLE'
  | 'PERSONAL_ASSETS_WORKBENCH_FORBIDDEN'

export const PERSONAL_ASSET_FAILURES: Readonly<
  Record<PersonalAssetErrorCode, { status: number; message: string }>
> = {
  PERSONAL_ASSET_INVALID_INPUT: { status: 400, message: '个人素材请求参数不合法' },
  PERSONAL_ASSET_NOT_FOUND: { status: 404, message: '素材条目不存在或无权访问' },
  PERSONAL_ASSET_CONFLICT: { status: 409, message: '素材条目状态已变化，请刷新后重试' },
  PERSONAL_ASSET_PACKAGE_INVALID: { status: 400, message: '素材压缩包格式无效或内容不完整' },
  PERSONAL_ASSET_PACKAGE_TOO_LARGE: { status: 413, message: '素材压缩包或文件超过大小上限' },
  PERSONAL_ASSET_EXPORT_EMPTY: { status: 400, message: '暂无素材可导出' },
  PERSONAL_ASSET_FILE_INTEGRITY: { status: 409, message: '素材文件摘要与登记不一致' },
  PERSONAL_ASSET_FORMAT_UNSUPPORTED: { status: 415, message: '素材格式不受支持，请更换文件后重试' },
  PERSONAL_ASSET_STORAGE_FAILED: { status: 502, message: '素材存储暂时不可用，请稍后重试' },
  PERSONAL_ASSET_VERSION_UNAVAILABLE: { status: 409, message: '素材版本不可用，请重新上传或导入' },
  PERSONAL_ASSETS_WORKBENCH_FORBIDDEN: { status: 403, message: '个人素材库仅属于 IC 工作台' },
}

export class PersonalAssetError extends Error {
  constructor(readonly code: PersonalAssetErrorCode) {
    super(PERSONAL_ASSET_FAILURES[code].message)
    this.name = 'PersonalAssetError'
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}
