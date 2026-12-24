import type { DeliveryErrorCode } from './delivery/index.js'

export const DELIVERY_FAILURES: Readonly<Record<DeliveryErrorCode, { status: number; message: string }>> = {
  INVALID_DELIVERY_INPUT: { status: 400, message: '请求参数不合法' },
  DELIVERY_LOCAL_PATH_FORBIDDEN: { status: 400, message: '交付归档不接受本机目录路径' },
  DELIVERY_KIND_MISMATCH: { status: 400, message: '交付项类型与当前工作台不匹配' },
  DELIVERY_DIGEST_MISMATCH: { status: 422, message: '交付项摘要或大小不匹配' },
  DELIVERY_ARCHIVE_NOT_FOUND: { status: 404, message: '交付归档不存在或无权访问' },
  DELIVERY_ITEM_NOT_FOUND: { status: 404, message: '交付项不存在或无权访问' },
  DELIVERY_GRANT_NOT_FOUND: { status: 404, message: '下载授权不存在或无权访问' },
  DELIVERY_ARCHIVE_CONFLICT: { status: 409, message: '归档请求与已有归档冲突' },
  DELIVERY_ARCHIVE_INCOMPLETE: { status: 409, message: '交付归档尚未上传完成' },
  DELIVERY_GRANT_ACTIVE: { status: 409, message: '下载授权尚未过期' },
  DELIVERY_STATE_INCONSISTENT: { status: 500, message: '交付归档状态异常' },
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}
