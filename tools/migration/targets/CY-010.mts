import { runAdapter } from '../adapter.mts'
import { bookImageDimensions } from '../../../apps/api/test/support/book-http-assertions.mts'
import { sixPagePdf, corruptPdf } from '../../../apps/api/test/support/book-pdf-fixture.mts'
import { BookError } from '../../../apps/api/src/books/errors.ts'
import { inspectPdf, renderPdfPage } from '../../../apps/api/src/books/pdf.ts'

type Input = { corrupt: true } | { page: number; mode: 'cover' | 'page' }
await runAdapter(async (input: Input) => {
  try {
    const bytes = 'corrupt' in input ? corruptPdf() : sixPagePdf()
    const book = await inspectPdf(bytes, 'park.pdf')
    if ('corrupt' in input) return { count: book.pageCount }
    const rendered = await renderPdfPage(bytes, input.page, input.mode)
    const image = await bookImageDimensions(rendered.bytes)
    return {
      count: book.pageCount,
      text: book.pages.find((p) => p.page === input.page)?.text.trim(),
      rotation: rendered.rotation,
      orientation: rendered.orientation,
      image: [image.width, image.height],
    }
  } catch (error) {
    if (
      error instanceof BookError &&
      (error.code === 'BOOK_PDF_CORRUPT' || error.code === 'BOOK_PAGE_OUT_OF_RANGE')
    )
      return { error: error.code }
    throw error
  }
})
