import { runAdapter } from '../adapter.mts'
import { createRequire } from 'node:module'
import { sixPagePdf, corruptPdf } from '../../../apps/api/test/support/book-pdf-fixture.mts'
import { BookError } from '../../../apps/api/src/books/errors.ts'
import { inspectPdf, renderPdfPage } from '../../../apps/api/src/books/pdf.ts'

const requireApi = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const { loadImage }: { loadImage: (bytes: Buffer) => Promise<{ width: number; height: number }> } =
  requireApi('@napi-rs/canvas')

type Input = { corrupt: true } | { page: number; mode: 'cover' | 'page' }
await runAdapter(async (input: Input) => {
  try {
    const bytes = 'corrupt' in input ? corruptPdf() : sixPagePdf()
    const book = await inspectPdf(bytes, 'park.pdf')
    if ('corrupt' in input) return { count: book.pageCount }
    const rendered = await renderPdfPage(bytes, input.page, input.mode)
    const image = await loadImage(rendered.bytes)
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
