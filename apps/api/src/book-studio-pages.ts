import type { BookAssetGateway, BookGatewayContext } from './book-asset-gateway.js'
import { BookError } from './books/errors.js'
import { assertRenderedMeta, pageNotFound } from './book-http-support.js'
import { renderPdfPage } from './books/pdf.js'
import type { BookDetailRecord } from './books/types.js'

export async function renderBookPages(
  assets: Pick<BookAssetGateway, 'readSource'>,
  context: BookGatewayContext,
  detail: BookDetailRecord,
  pages: number[],
) {
  if (context.bookId !== detail.book.id) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
  const source = await assets.readSource(context, detail.book.source)
  const images = new Map<number, Buffer>()
  for (const page of new Set(pages)) {
    const meta = detail.pages.find((item) => item.page === page)
    if (!meta) throw pageNotFound(page)
    const rendered = await renderPdfPage(source, page, 'page')
    assertRenderedMeta(meta, rendered, page)
    images.set(page, rendered.bytes)
  }
  return images
}
