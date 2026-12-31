import { createHash } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { BookGatewayContext } from './book-asset-gateway.js'
import type { BookErrorCode } from './books/errors.js'
import { BookError } from './books/errors.js'
import type { BookImageQuery } from './books/policy.js'
import type {
  BookPageImageRecord,
  BookPageRecord,
  BookRecord,
  BookScope,
  RenderedPage,
} from './books/types.js'

export type BookHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
}

export const BAD_BOOK_FILE_MESSAGE = '请导入150MB以内的PDF。'

export const bookFailureByCode: Readonly<Record<BookErrorCode, { status: number; message: string }>> = {
  INVALID_BOOK_INPUT: { status: 400, message: '请求参数不合法' },
  BOOK_WORKBENCH_FORBIDDEN: { status: 403, message: '图书仅属于 CY 工作台' },
  BOOK_NOT_FOUND: { status: 404, message: '图书不存在或无权访问' },
  BOOK_VERSION_CONFLICT: { status: 412, message: '图书版本已变化，请刷新后重试。' },
  BOOK_PDF_FILE_INVALID: { status: 400, message: BAD_BOOK_FILE_MESSAGE },
  BOOK_PDF_ENCRYPTED: { status: 422, message: '请先提供可直接打开的PDF。' },
  BOOK_PDF_CORRUPT: { status: 422, message: 'PDF 文件损坏或格式不受支持，无法解析。' },
  BOOK_PDF_UNSUPPORTED: { status: 422, message: 'PDF 文件包含暂不支持的格式或加密方式。' },
  BOOK_PDF_PAGE_COUNT_INVALID: { status: 422, message: 'PDF页数需要在1至1500页之间。' },
  BOOK_PAGE_BAD: { status: 422, message: 'PDF 书页损坏或格式无效。' },
  BOOK_PAGE_OUT_OF_RANGE: { status: 400, message: '页码超出范围。' },
  BOOK_PAGE_DIRECTION_MISMATCH: { status: 409, message: '书页方向不符。' },
  BOOK_SOURCE_VERSION_MISMATCH: { status: 409, message: '书籍引用的 PDF 版本与登记版本不一致。' },
  BOOK_SOURCE_UNAVAILABLE: { status: 503, message: '无法读取书籍源 PDF，请稍后重试。' },
  BOOK_SOURCE_REGISTRATION_FAILED: { status: 409, message: '素材引用登记失败，请稍后重试。' },
  BOOK_IMPORT_FAILED: { status: 500, message: 'PDF 导入失败，请稍后重试。' },
  BOOK_IDEA_NOT_FOUND: { status: 404, message: '稿件不存在。' },
  BOOK_NO_IDEAS: { status: 422, message: '没有提取到足够正文，请先补充可提取文字的PDF。' },
  BOOK_AI_FAILED: { status: 502, message: 'AI 生成稿件失败，请稍后重试。' },
  BOOK_AI_INVALID_OUTPUT: { status: 422, message: 'AI 返回的稿件格式不符合要求，请重试。' },
  BOOK_DRAFT_NOT_FOUND: { status: 404, message: '制作任务不存在。' },
  BOOK_DRAFT_REVISION_CONFLICT: { status: 409, message: '制作任务已更新，请刷新后操作。' },
  BOOK_SCRIPT_INVALID: { status: 400, message: '文案需为10至8000字。' },
  BOOK_CATEGORY_INVALID: { status: 400, message: '稿件分类不合法。' },
  BOOK_STYLE_INVALID: { status: 400, message: '样式选择不合法。' },
  BOOK_AUDIO_REQUIRED: { status: 409, message: '还未生成配音，请先生成配音。' },
  BOOK_AUDIO_INVALID: { status: 400, message: '读不到有效音轨，请换一个可播放的音频文件。' },
  BOOK_AUDIO_DURATION: { status: 400, message: '音频时长应为 0.5 秒至 30 分钟。' },
  BOOK_AUDIO_TOO_SHORT: { status: 422, message: '配音时长太短。' },
  BOOK_ALIGNMENT_FAILED: {
    status: 422,
    message: '配音与当前文案差异较大，不能绑定。请核对文案或重新生成配音。',
  },
  BOOK_ALIGNMENT_ANCHORS: { status: 422, message: '没有找到足够的配音时间锚点，请检查配音。' },
  BOOK_SPEECH_FAILED: { status: 502, message: '配音对齐失败，请稍后重试。' },
  BOOK_LAYOUT_STALE: { status: 409, message: '文案或配音已变化，请重新生成排版。' },
  BOOK_SCENE_LIMIT: {
    status: 422,
    message: '文案超过当前12种独立主动态的容量，请拆成多条视频；不会重复套用同一个动效填充。',
  },
  BOOK_APPROVAL_REQUIRED: { status: 409, message: '请确认当前版本的排版。' },
  BOOK_APPROVAL_INVALID: { status: 400, message: '请选择排版。' },
  BOOK_RENDER_FAILED: { status: 500, message: '成片渲染失败，请稍后重试。' },
  BOOK_PLATFORM_FAILED: { status: 502, message: '中台服务暂不可用，请稍后重试。' },
  BOOK_CREATION_MODE_INVALID: { status: 400, message: '请选择图书创作模式。' },
  BOOK_CREATION_STYLE_INVALID: { status: 400, message: '请从可用风格中选择 1 至 30 个不同风格。' },
  BOOK_CREATION_BRIEF_INVALID: { status: 400, message: '自由创作请填写不超过 500 字的创作要求。' },
  BOOK_CREATION_SOURCE_INVALID: { status: 400, message: '请选择本书的历史成片。' },
  BOOK_CREATION_SOURCE_UNAVAILABLE: {
    status: 409,
    message: '这条历史成片缺少可用分镜或已移除，无法延续，请重新选择本书成片。',
  },
  BOOK_CREATION_CONFIRMATION_REQUIRED: {
    status: 409,
    message: '自由创作需要先确认模型与计费条件。',
  },
  BOOK_CREATION_CONFIRMATION_INVALID: {
    status: 409,
    message: '自由创作确认已失效，请重新确认模型与计费条件。',
  },
  BOOK_CREATION_MODEL_UNAVAILABLE: {
    status: 422,
    message: '自由创作模型不可用，请更换模型或稍后重试。',
  },
  BOOK_CREATION_AST_REJECTED: { status: 422, message: 'TSX 片段未通过白名单校验。' },
  BOOK_CREATION_TIMEOUT: {
    status: 504,
    message: '自由创作渲染超时，已清理临时目录且未生成可发布文件。',
  },
  BOOK_CREATION_RENDER_FAILED: { status: 500, message: '自由创作渲染失败，未生成可发布文件。' },
  BOOK_CREATION_NETWORK_BLOCKED: {
    status: 403,
    message: '自由创作渲染尝试访问外部网络，已拒绝。',
  },
  BOOK_CREATION_RUN_NOT_FOUND: { status: 404, message: '创作记录不存在。' },
  BOOK_CREATION_FINGERPRINT_DUPLICATE: {
    status: 409,
    message: '画面结构与本书已完成作品重复，请重新构思。',
  },
  BOOK_CREATION_STOPPED: { status: 409, message: '已停止自动出片，原素材已保留。' },
  BOOK_CREATION_STATE_INVALID: { status: 409, message: '创作记录已更新，请刷新后重试。' },
  BOOK_CREATION_BATCH_CONFLICT: {
    status: 409,
    message: '批次编号已被其他请求占用，请使用新的批次编号。',
  },
  BOOK_CREATION_BATCH_RUNNING: { status: 409, message: '批次仍在执行中，请稍后查看结果。' },
  BOOK_CREATION_BATCH_NOT_FOUND: { status: 404, message: '创作批次不存在。' },
  BOOK_CREATION_DISK_QUOTA: { status: 507, message: '磁盘配额不足，请稍后重试或减少批量条目。' },
  BOOK_CREATION_QUEUE_TIMEOUT: { status: 503, message: '批量创作排队超时，请稍后重试。' },
}

export function bookScopeOf(scope: BookHttpScope): BookScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

export function bookGatewayContext(scope: BookHttpScope, bookId: string): BookGatewayContext {
  return { scope: bookScopeOf(scope), userId: scope.userId, bookId }
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function defaultKeywords(title: string): string[] {
  if (title.includes('宠物')) return ['AI 宠物经济 书', 'AI 副业 书', '一人公司 书']
  return [`${title} 书`]
}

export function uploadBytes(body: unknown): Buffer {
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  return Buffer.alloc(0)
}

export function pageOutOfRange(page: number, pageCount: number): BookError {
  return new BookError('BOOK_PAGE_OUT_OF_RANGE', `页码超出范围：第 ${page} 页无效（共 ${pageCount} 页）。`)
}

export function pageNotFound(page: number): BookError {
  return new BookError('BOOK_PAGE_OUT_OF_RANGE', `页码超出范围：第 ${page} 页无效。`)
}

export function assertPageDirection(meta: BookPageRecord, query: BookImageQuery, page: number): void {
  if (query.orientation !== undefined && query.orientation !== meta.orientation) {
    throw new BookError(
      'BOOK_PAGE_DIRECTION_MISMATCH',
      `第 ${page} 页方向不符：该页为 ${meta.orientation}，请求为 ${query.orientation}。`,
    )
  }
  if (query.rotation !== undefined && query.rotation !== meta.rotation) {
    throw new BookError(
      'BOOK_PAGE_DIRECTION_MISMATCH',
      `第 ${page} 页旋转角度不符：该页为 ${meta.rotation}°，请求为 ${query.rotation}°。`,
    )
  }
}

export function assertRenderedMeta(meta: BookPageRecord, rendered: RenderedPage, page: number): void {
  const consistent =
    rendered.rotation === meta.rotation &&
    rendered.orientation === meta.orientation &&
    Math.abs(rendered.sourceWidth - meta.width) < 0.5 &&
    Math.abs(rendered.sourceHeight - meta.height) < 0.5
  if (!consistent) {
    throw new BookError('BOOK_SOURCE_VERSION_MISMATCH', `第 ${page} 页与导入时记录的页面元数据不一致。`)
  }
}

export function bookImageResult(
  book: BookRecord,
  image: BookPageImageRecord,
  meta: BookPageRecord,
): AccessResult {
  return {
    status: 200,
    body: image.data,
    contentType: image.contentType,
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Book-Version': String(book.version),
      'X-Book-Cover-Page': String(book.coverPage),
      'X-Book-Page': String(image.page),
      'X-Page-Number': String(image.page),
      'X-Page-Variant': image.variant,
      'X-Page-Rotation': String(meta.rotation),
      'X-Page-Orientation': meta.orientation,
      'X-Image-Width': String(image.width),
      'X-Image-Height': String(image.height),
    },
  }
}
