import { chineseBookPdf } from './support/book-cmap-fixture.mts'
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { test } from 'node:test'
import { BookError } from '../src/books/errors.ts'
import { inspectPdf, renderPdfPage, resolveBookTitle, orientationFor } from '../src/books/pdf.ts'
import { buildPdfFixture, corruptPdf, encryptedPdf, sixPagePdf } from './support/book-pdf-fixture.mts'

function errorCodeOf(error: unknown): { code: string; message: string } {
  assert.ok(error instanceof BookError, `应抛出 BookError，实际为 ${String(error)}`)
  return { code: error.code, message: error.message }
}

async function expectBookError(
  action: () => Promise<unknown>,
  code: string,
): Promise<{ code: string; message: string }> {
  try {
    await action()
  } catch (error) {
    const parsed = errorCodeOf(error)
    assert.equal(parsed.code, code)
    return parsed
  }
  assert.fail(`应失败并返回 ${code}`)
}

type InkStats = { count: number; minX: number; minY: number; maxX: number; maxY: number }

async function captureWarnings<T>(action: () => Promise<T>): Promise<{ value: T; warnings: string[] }> {
  const warnings: string[] = []
  const originalWarn = console.warn
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((entry) => String(entry)).join(' '))
  }
  try {
    return { value: await action(), warnings }
  } finally {
    console.warn = originalWarn
  }
}

async function textInk(
  bytes: Buffer,
  region: { x0: number; y0: number; x1: number; y1: number },
): Promise<InkStats> {
  const image = await loadImage(bytes)
  const canvas = createCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  const scale = image.width / 600
  const x0 = Math.floor(region.x0 * scale)
  const y0 = Math.floor(region.y0 * scale)
  const width = Math.ceil(region.x1 * scale) - x0
  const height = Math.ceil(region.y1 * scale) - y0
  const data = context.getImageData(x0, y0, width, height).data
  let count = 0
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      if ((data[index] ?? 255) < 245 || (data[index + 1] ?? 255) < 245 || (data[index + 2] ?? 255) < 245) {
        count += 1
        minX = Math.min(minX, x + x0)
        maxX = Math.max(maxX, x + x0)
        minY = Math.min(minY, y + y0)
        maxY = Math.max(maxY, y + y0)
      }
    }
  }
  return { count, minX, minY, maxX, maxY }
}

test('CY-010 合成六页 PDF 完整校验页码、旋转、方向与文字', async () => {
  const bytes = sixPagePdf()
  const inspection = await inspectPdf(bytes, 'six.pdf')
  assert.equal(inspection.pageCount, 6)
  assert.equal(inspection.metadataTitle, 'Synthetic Six Page Book')
  assert.equal(inspection.author, 'Synthetic Author')
  assert.deepEqual(
    inspection.pages.map((page) => page.page),
    [1, 2, 3, 4, 5, 6],
  )
  const first = inspection.pages[0]!
  assert.equal(first.rotation, 0)
  assert.equal(first.orientation, 'portrait')
  assert.equal(first.width, 600)
  assert.equal(first.height, 800)
  assert.ok(first.text.includes('Synthetic page 1 content'))
  const fifth = inspection.pages[4]!
  assert.equal(fifth.rotation, 90)
  assert.equal(fifth.orientation, 'landscape')
  assert.equal(fifth.width, 800)
  assert.equal(fifth.height, 600)
  assert.ok(fifth.text.includes('Synthetic page 5 content'))
})

test('CY-010 标准字体数据加载后检查、封面与书页渲染无警告且文本区域有墨迹', async () => {
  const bytes = sixPagePdf()
  const captured = await captureWarnings(async () => ({
    inspection: await inspectPdf(bytes, 'six.pdf'),
    cover: await renderPdfPage(bytes, 1, 'cover'),
    page: await renderPdfPage(bytes, 1, 'page'),
  }))
  assert.equal(captured.value.inspection.pageCount, 6)
  assert.ok(
    !captured.warnings.some((entry) => entry.includes('standardFontDataUrl')),
    `渲染不应缺少标准字体目录: ${captured.warnings.join(' | ')}`,
  )
  assert.deepEqual(captured.warnings, [])

  const pageInk = await textInk(captured.value.page.bytes, { x0: 60, y0: 70, x1: 330, y1: 120 })
  assert.ok(pageInk.count > 1000, `书页文本区域应绘制标准字体文本: ${JSON.stringify(pageInk)}`)
  assert.ok(pageInk.maxX - pageInk.minX > 350, `书页文本宽度异常: ${JSON.stringify(pageInk)}`)
  assert.ok(pageInk.maxY - pageInk.minY > 30, `书页文本高度异常: ${JSON.stringify(pageInk)}`)

  const coverInk = await textInk(captured.value.cover.bytes, { x0: 60, y0: 70, x1: 330, y1: 120 })
  assert.ok(coverInk.count > 200, `封面文本区域应绘制标准字体文本: ${JSON.stringify(coverInk)}`)
  assert.ok(coverInk.maxX - coverInk.minX > 150, `封面文本宽度异常: ${JSON.stringify(coverInk)}`)
  assert.ok(coverInk.maxY - coverInk.minY > 12, `封面文本高度异常: ${JSON.stringify(coverInk)}`)
})

test('CY-010 服务端转图尺寸与方向：封面 480 宽、书页按原方向', async () => {
  const bytes = sixPagePdf()
  const page1 = await renderPdfPage(bytes, 1, 'page')
  assert.equal(page1.width, 1200)
  assert.equal(page1.height, 1600)
  assert.equal(page1.rotation, 0)
  assert.equal(page1.orientation, 'portrait')
  assert.deepEqual([...page1.bytes.subarray(0, 3)], [0xff, 0xd8, 0xff])
  const image1 = await loadImage(page1.bytes)
  assert.equal(image1.width, 1200)
  assert.equal(image1.height, 1600)

  const page5 = await renderPdfPage(bytes, 5, 'page')
  assert.equal(page5.width, 1500)
  assert.equal(page5.height, 1125)
  assert.equal(page5.rotation, 90)
  assert.equal(page5.orientation, 'landscape')
  assert.equal(page5.sourceWidth, 800)
  assert.equal(page5.sourceHeight, 600)

  const cover1 = await renderPdfPage(bytes, 1, 'cover')
  assert.equal(cover1.width, 480)
  assert.equal(cover1.height, 640)
  const cover5 = await renderPdfPage(bytes, 5, 'cover')
  assert.equal(cover5.width, 480)
  assert.equal(cover5.height, 360)
  assert.equal(cover5.rotation, 90)
  assert.equal(cover5.orientation, 'landscape')
})

test('CY-010 加密、损坏、坏旋转页、坏尺寸页与超范围页码给出可定位错误', async () => {
  const encrypted = await expectBookError(
    () => inspectPdf(encryptedPdf(), 'locked.pdf'),
    'BOOK_PDF_ENCRYPTED',
  )
  assert.equal(encrypted.message, '请先提供可直接打开的PDF。')

  const corrupt = await expectBookError(() => inspectPdf(corruptPdf(), 'broken.pdf'), 'BOOK_PDF_CORRUPT')
  assert.ok(corrupt.message.includes('broken.pdf'))
  assert.ok(corrupt.message.includes('损坏'))
  assert.ok(!corrupt.message.includes('Failed to fetch'))

  const truncated = await expectBookError(
    () => inspectPdf(sixPagePdf().subarray(0, 300), 'short.pdf'),
    'BOOK_PDF_CORRUPT',
  )
  assert.ok(truncated.message.includes('short.pdf'))

  const badRotation = buildPdfFixture({ rotatePage: 4, rotateAngle: 45 })
  const rotation = await expectBookError(() => inspectPdf(badRotation, 'rotate.pdf'), 'BOOK_PAGE_BAD')
  assert.ok(rotation.message.includes('第 4 页'))

  const badSize = buildPdfFixture({ badPage: { page: 2, box: '[0 0 0 800]' } })
  const size = await expectBookError(() => inspectPdf(badSize, 'size.pdf'), 'BOOK_PAGE_BAD')
  assert.ok(size.message.includes('第 2 页'))

  const tooMany = buildPdfFixture({ pageCount: 1501 })
  const count = await expectBookError(() => inspectPdf(tooMany, 'long.pdf'), 'BOOK_PDF_PAGE_COUNT_INVALID')
  assert.equal(count.message, 'PDF页数需要在1至1500页之间。')

  const range = await expectBookError(() => renderPdfPage(sixPagePdf(), 7, 'page'), 'BOOK_PAGE_OUT_OF_RANGE')
  assert.ok(range.message.includes('页码超出范围'))
  assert.ok(range.message.includes('第 7 页'))
  assert.ok(range.message.includes('共 6 页'))
})

test('CY-010 极端页面尺寸与不安全输出画布返回含页号的 BOOK_PAGE_BAD', async () => {
  const tinyWidth = buildPdfFixture({ badPage: { page: 2, box: '[0 0 0.01 800]' } })
  const tinyInspect = await expectBookError(() => inspectPdf(tinyWidth, 'tiny.pdf'), 'BOOK_PAGE_BAD')
  assert.ok(tinyInspect.message.includes('第 2 页'))
  const tinyCover = await expectBookError(() => renderPdfPage(tinyWidth, 2, 'cover'), 'BOOK_PAGE_BAD')
  assert.ok(tinyCover.message.includes('第 2 页'))

  const hugeBox = buildPdfFixture({ badPage: { page: 3, box: '[0 0 30000 800]' } })
  const hugeInspect = await expectBookError(() => inspectPdf(hugeBox, 'huge.pdf'), 'BOOK_PAGE_BAD')
  assert.ok(hugeInspect.message.includes('第 3 页'))
  const hugePage = await expectBookError(() => renderPdfPage(hugeBox, 3, 'page'), 'BOOK_PAGE_BAD')
  assert.ok(hugePage.message.includes('第 3 页'))

  const tallOutput = buildPdfFixture({ badPage: { page: 4, box: '[0 0 1 8000]' } })
  const tallInspect = await expectBookError(() => inspectPdf(tallOutput, 'tall.pdf'), 'BOOK_PAGE_BAD')
  assert.ok(tallInspect.message.includes('第 4 页'))
  const tallCover = await expectBookError(() => renderPdfPage(tallOutput, 4, 'cover'), 'BOOK_PAGE_BAD')
  assert.ok(tallCover.message.includes('第 4 页'))
  const tallPage = await expectBookError(() => renderPdfPage(tallOutput, 4, 'page'), 'BOOK_PAGE_BAD')
  assert.ok(tallPage.message.includes('第 4 页'))

  const largeArea = buildPdfFixture({ badPage: { page: 5, box: '[0 0 1000 5400]' } })
  const areaInspect = await expectBookError(() => inspectPdf(largeArea, 'area.pdf'), 'BOOK_PAGE_BAD')
  assert.ok(areaInspect.message.includes('第 5 页'))
  const areaPage = await expectBookError(() => renderPdfPage(largeArea, 5, 'page'), 'BOOK_PAGE_BAD')
  assert.ok(areaPage.message.includes('第 5 页'))
})

test('CY-010 书名回退与 -210 截断规则、方向判定', async () => {
  assert.equal(resolveBookTitle('  ', '我的书.pdf'), '我的书')
  const long = `${'甲'.repeat(70)}-210后记`
  assert.equal(resolveBookTitle(long, 'fallback.pdf'), '甲'.repeat(70))
  assert.equal(resolveBookTitle('', 'book.PDF'), 'book')
  assert.equal(orientationFor(800, 800), 'square')
  assert.equal(orientationFor(600, 800), 'portrait')
  assert.equal(orientationFor(800, 600), 'landscape')
})

test('CY-011 离线解码 UniGB 中文，纯图页保留旋转且不产生文字', async () => {
  const bytes = await chineseBookPdf()
  const { pages } = await inspectPdf(bytes, 'chinese.pdf')
  assert.deepEqual(
    pages.map((p) => [p.text, p.rotation]),
    [
      ['一森', 0],
      ['', 90],
    ],
  )
})

test('CY-011 中文页图和封面分别绘制一与森，不重复绘制缺字框', async () => {
  const bytes = await chineseBookPdf()
  for (const mode of ['cover', 'page'] as const) {
    const rendered = await renderPdfPage(bytes, 1, mode)
    const line = await textInk(rendered.bytes, { x0: 72, y0: 44, x1: 120, y1: 116 })
    const trees = await textInk(rendered.bytes, { x0: 120, y0: 44, x1: 168, y1: 116 })
    assert.ok(line.count > 0 && trees.count > line.count * 2, mode)
  }
})
