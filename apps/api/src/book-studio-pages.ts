import type { BookAssetGateway, BookGatewayContext } from './book-asset-gateway.js'
import { BookError } from './books/errors.js'
import { STUDIO_CATEGORIES, type StudioDraft, type StudioScene } from './books/studio.js'
import {
  type BookHttpScope,
  sha256Hex,
  bookGatewayContext,
  assertRenderedMeta,
  pageNotFound,
} from './book-http-support.js'
import { renderPdfPages } from './books/pdf.js'
import type { BookDetailRecord } from './books/types.js'

export async function renderBookPages(
  assets: Pick<BookAssetGateway, 'readSource'>,
  context: BookGatewayContext,
  detail: BookDetailRecord,
  pages: number[],
) {
  const { book } = detail
  assertBookScope(context, book)
  const metadata = new Map(detail.pages.map((meta) => [meta.page, meta]))
  const numbers = [...new Set(pages)]
  for (const page of numbers) {
    if (!Number.isSafeInteger(page) || page < 1 || page > book.pageCount || !metadata.has(page))
      throw pageNotFound(page)
  }
  const source = await assets.readSource(context, book.source)
  const images = new Map<number, Buffer>()
  for (const [page, rendered] of await renderPdfPages(source, numbers, 'page')) {
    assertRenderedMeta(metadata.get(page)!, rendered, page)
    images.set(page, rendered.bytes)
  }
  return images
}

export type PageSlot = { page: number; behind?: number; full: boolean } | null
export type StudioPages = { digest: string; slots: PageSlot[]; images: ReadonlyMap<number, Buffer> }

// CY-Studio book-film.tsx 的 pages/live 使用正文，其他类别分别处理封面、正文和纯排版镜头。
function pageSlot(
  draft: Pick<StudioDraft, 'category' | 'pageRefs'>,
  scene: Pick<StudioScene, 'page' | 'motion'>,
  index: number,
  cover: number,
): PageSlot {
  const full = draft.category === 'pages' || draft.category === 'live'
  if (!full && scene.motion === 'book-close') return { page: cover, full }
  if (
    !full &&
    !['type-reveal', 'page-focus', 'orbit-detail', 'page-turn', 'mask-uncover'].includes(scene.motion)
  )
    return null
  if (scene.page !== draft.pageRefs[Math.min(index, draft.pageRefs.length - 1)]) {
    throw new BookError('BOOK_SOURCE_VERSION_MISMATCH', '镜头与选稿书页不一致。')
  }
  return !full && scene.motion === 'page-turn'
    ? { page: scene.page, behind: cover, full }
    : { page: scene.page, full }
}

export async function studioPages(
  assets: Pick<BookAssetGateway, 'readSource'>,
  scope: BookHttpScope,
  detail: BookDetailRecord,
  draft: Pick<StudioDraft, 'category' | 'pageRefs'>,
  scenes: readonly Pick<StudioScene, 'page' | 'motion'>[],
) {
  // 独立的样式规划没有图书类别，不能仅凭动效名读取 PDF。
  if (!STUDIO_CATEGORIES.includes(draft.category)) return undefined
  const slots = scenes.map((scene, i) => pageSlot(draft, scene, i, detail.book.coverPage))
  const numbers = slots.flatMap((slot) =>
    slot === null ? [] : slot.behind === undefined ? [slot.page] : [slot.behind, slot.page],
  )
  if (!numbers.length) return undefined
  const images = await renderBookPages(assets, bookGatewayContext(scope, detail.book.id), detail, numbers)
  const { versionId, sha256 } = detail.book.source
  const digest = sha256Hex(
    Buffer.from(
      JSON.stringify([versionId, sha256, slots, [...images].map(([page, jpeg]) => [page, sha256Hex(jpeg)])]),
    ),
  )
  return { slots, images, digest }
}

function assertBookScope(context: BookGatewayContext, book: BookDetailRecord['book']) {
  if (
    context.bookId !== book.id ||
    context.scope.workspaceId !== book.workspaceId ||
    context.scope.ownerNamespace !== book.ownerNamespace ||
    context.scope.workbench !== book.workbench
  )
    throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
}
