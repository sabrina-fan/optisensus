import { createCanvas, DOMMatrix, ImageData, Path2D, type SKRSContext2D } from '@napi-rs/canvas'
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import type { PdfJsDocument, PdfJsLoadingTask, PdfJsPage } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { BookError } from './errors.ts'
import type { PageOrientation, PdfInspection, PdfPageInfo, RenderedPage } from './types.ts'

export const MAX_PDF_BYTES = 150_000_000
const MAX_PDF_PAGES = 1500
const MIN_PDF_PAGE_SIDE = 1
const MAX_PDF_PAGE_SIDE = 14_400
const COVER_WIDTH = 480
const PAGE_MAX_WIDTH = 1500
const PAGE_MAX_SCALE = 2
const MAX_CANVAS_SIDE = 8192
const MAX_CANVAS_PIXELS = 10_000_000
const pdfJsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

type PdfJsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
type StructuralPage = { page: number; rotation: number }

let pdfjsPromise: Promise<PdfJsModule> | undefined
let renderQueue: Promise<void> = Promise.resolve()

function installCanvasGlobals(): void {
  const globals = globalThis as unknown as Record<string, unknown>
  if (!globals.DOMMatrix) globals.DOMMatrix = DOMMatrix
  if (!globals.ImageData) globals.ImageData = ImageData
  if (!globals.Path2D) globals.Path2D = Path2D
}

function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    installCanvasGlobals()
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').catch((error: unknown) => {
      pdfjsPromise = undefined
      throw error
    })
  }
  return pdfjsPromise
}

export function normalizeRotation(angle: number): number {
  return ((angle % 360) + 360) % 360
}

export function orientationFor(width: number, height: number): PageOrientation {
  if (width > height) return 'landscape'
  if (width < height) return 'portrait'
  return 'square'
}

function corrupted(fileName: string): never {
  throw new BookError('BOOK_PDF_CORRUPT', `PDF 文件“${fileName}”损坏或格式不受支持，无法解析。`)
}

function pageBad(page: number, reason: string): never {
  throw new BookError('BOOK_PAGE_BAD', `第 ${page} 页${reason}`)
}

function assertPageSize(page: number, width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height)) pageBad(page, '尺寸无效。')
  if (width < MIN_PDF_PAGE_SIDE || height < MIN_PDF_PAGE_SIDE) pageBad(page, '尺寸无效。')
  if (width > MAX_PDF_PAGE_SIDE || height > MAX_PDF_PAGE_SIDE) pageBad(page, '尺寸超出安全范围。')
}

function renderScale(baseWidth: number, mode: 'cover' | 'page'): number {
  return mode === 'cover' ? COVER_WIDTH / baseWidth : Math.min(PAGE_MAX_SCALE, PAGE_MAX_WIDTH / baseWidth)
}

function assertCanvasBounds(page: number, width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    pageBad(page, '尺寸无效。')
  }
  if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE || width * height > MAX_CANVAS_PIXELS) {
    pageBad(page, '输出尺寸超出安全上限。')
  }
}

function scaledCanvasSize(
  page: number,
  base: { width: number; height: number },
  mode: 'cover' | 'page',
): { scale: number; width: number; height: number } {
  const scale = renderScale(base.width, mode)
  if (!Number.isFinite(scale) || scale <= 0) pageBad(page, '尺寸无效。')
  const width = Math.max(1, Math.round(base.width * scale))
  const height = Math.max(1, Math.round(base.height * scale))
  assertCanvasBounds(page, width, height)
  return { scale, width, height }
}

function assertRenderable(page: number, base: { width: number; height: number }): void {
  scaledCanvasSize(page, base, 'cover')
  scaledCanvasSize(page, base, 'page')
}

function mapPdfLibError(error: unknown, fileName: string): never {
  const message = error instanceof Error ? error.message.toLowerCase() : ''
  if (message.includes('encrypted')) {
    throw new BookError('BOOK_PDF_ENCRYPTED', '请先提供可直接打开的PDF。')
  }
  return corrupted(fileName)
}

function mapPdfJsError(error: unknown, fileName: string): never {
  const name = error instanceof Error ? error.name : ''
  if (name === 'PasswordException') {
    throw new BookError('BOOK_PDF_ENCRYPTED', '请先提供可直接打开的PDF。')
  }
  if (name === 'InvalidPDFException' || name === 'FormatError') return corrupted(fileName)
  throw new BookError('BOOK_PDF_UNSUPPORTED', `PDF 文件“${fileName}”包含暂不支持的格式或加密方式。`)
}

function readStructuralPage(doc: PDFDocument, index: number): StructuralPage {
  const page = index + 1
  let rotation: number
  let size: { width: number; height: number }
  try {
    const raw = doc.getPage(index).getRotation()
    size = doc.getPage(index).getSize()
    if (raw.type !== 'degrees' || !Number.isFinite(raw.angle) || raw.angle % 90 !== 0) {
      pageBad(page, '旋转角度无效，仅支持 90° 的倍数。')
    }
    rotation = normalizeRotation(raw.angle)
  } catch (error) {
    if (error instanceof BookError) throw error
    return pageBad(page, '结构损坏，无法读取页面信息。')
  }
  assertPageSize(page, size.width, size.height)
  return { page, rotation }
}

function safeMetadata(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

type Structure = {
  pageCount: number
  metadataTitle: string
  author: string
  pages: StructuralPage[]
}

function readStructureFrom(doc: PDFDocument, fileName: string): Structure {
  let pageCount: number
  try {
    pageCount = doc.getPageCount()
  } catch {
    return corrupted(fileName)
  }
  if (pageCount < 1 || pageCount > MAX_PDF_PAGES) {
    throw new BookError('BOOK_PDF_PAGE_COUNT_INVALID', 'PDF页数需要在1至1500页之间。')
  }
  const pages: StructuralPage[] = []
  for (let index = 0; index < pageCount; index += 1) pages.push(readStructuralPage(doc, index))
  try {
    return {
      pageCount,
      metadataTitle: safeMetadata(doc.getTitle()),
      author: safeMetadata(doc.getAuthor()).slice(0, 180),
      pages,
    }
  } catch {
    return corrupted(fileName)
  }
}

async function readStructure(bytes: Buffer, fileName: string): Promise<Structure> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    return mapPdfLibError(error, fileName)
  }
  return readStructureFrom(doc, fileName)
}

async function openPdfJs(
  bytes: Buffer,
  fileName: string,
): Promise<{
  task: PdfJsLoadingTask
  doc: PdfJsDocument
}> {
  const pdfjs = await loadPdfJs()
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    standardFontDataUrl: join(pdfJsRoot, 'standard_fonts') + sep,
    cMapUrl: join(pdfJsRoot, 'cmaps') + sep,
    cMapPacked: true,
    useWorkerFetch: false,
  })
  try {
    return { task, doc: await task.promise }
  } catch (error) {
    await task.destroy().catch(() => undefined)
    mapPdfJsError(error, fileName)
  }
}

function pageViewport(page: PdfJsPage, pageNumber: number): { width: number; height: number } {
  let viewport: { width: number; height: number }
  try {
    viewport = page.getViewport({ scale: 1 })
  } catch {
    return pageBad(pageNumber, '尺寸无效。')
  }
  assertPageSize(pageNumber, viewport.width, viewport.height)
  return viewport
}

function textOfItems(items: readonly unknown[]): string {
  const parts: string[] = []
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const entry = item as { str?: unknown; hasEOL?: unknown }
    if (typeof entry.str === 'string') parts.push(entry.str)
    if (entry.hasEOL === true) parts.push('\n')
  }
  return parts.join('')
}

async function inspectPage(doc: PdfJsDocument, meta: StructuralPage): Promise<PdfPageInfo> {
  let page: PdfJsPage
  try {
    page = await doc.getPage(meta.page)
  } catch (error) {
    if (error instanceof BookError) throw error
    return pageBad(meta.page, '无法读取，页面可能已损坏。')
  }
  const viewport = pageViewport(page, meta.page)
  if (!Number.isFinite(page.rotate) || page.rotate % 90 !== 0) {
    pageBad(meta.page, '旋转角度无效，仅支持 90° 的倍数。')
  }
  if (normalizeRotation(page.rotate) !== meta.rotation) {
    pageBad(meta.page, '旋转元数据不一致。')
  }
  assertRenderable(meta.page, viewport)
  let text: string
  try {
    text = textOfItems((await page.getTextContent()).items)
  } catch {
    return pageBad(meta.page, '文字读取失败，页面可能已损坏。')
  }
  return {
    page: meta.page,
    text,
    rotation: meta.rotation,
    orientation: orientationFor(viewport.width, viewport.height),
    width: viewport.width,
    height: viewport.height,
  }
}

export async function inspectPdf(bytes: Buffer, fileName: string): Promise<PdfInspection> {
  const structure = await readStructure(bytes, fileName)
  const { task, doc } = await openPdfJs(bytes, fileName)
  try {
    if (doc.numPages !== structure.pageCount) corrupted(fileName)
    const pages: PdfPageInfo[] = []
    for (const meta of structure.pages) pages.push(await inspectPage(doc, meta))
    return {
      pageCount: pages.length,
      metadataTitle: structure.metadataTitle,
      author: structure.author,
      pages,
    }
  } finally {
    await task.destroy().catch(() => undefined)
  }
}

export function resolveBookTitle(metadataTitle: string, fileName: string): string {
  const stem = fileName.toLowerCase().endsWith('.pdf') ? fileName.slice(0, -4) : fileName
  const raw = metadataTitle.trim() || stem.trim() || '未命名书籍'
  let title = raw.slice(0, 180)
  if (title.length > 70) title = title.split('-210')[0] ?? title
  return title.trim().length > 0 ? title : '未命名书籍'
}

function serializedRender<T>(task: () => Promise<T>): Promise<T> {
  const run = renderQueue.then(task, task)
  renderQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function renderDocumentPage(
  doc: PdfJsDocument,
  pageNumber: number,
  mode: 'cover' | 'page',
): Promise<RenderedPage> {
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) {
    throw new BookError(
      'BOOK_PAGE_OUT_OF_RANGE',
      `页码超出范围：第 ${pageNumber} 页无效（共 ${doc.numPages} 页）。`,
    )
  }
  const page: PdfJsPage & { cleanup?: () => boolean } = await doc.getPage(pageNumber)
  try {
    const base = pageViewport(page, pageNumber)
    if (!Number.isFinite(page.rotate) || page.rotate % 90 !== 0) {
      pageBad(pageNumber, '旋转角度无效，仅支持 90° 的倍数。')
    }
    const scale = renderScale(base.width, mode)
    const viewport = page.getViewport({ scale })
    const width = Math.max(1, Math.round(viewport.width))
    const height = Math.max(1, Math.round(viewport.height))
    assertCanvasBounds(pageNumber, width, height)
    const canvas = createCanvas(width, height)
    try {
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      try {
        await page.render({
          canvasContext: context as unknown as SKRSContext2D,
          viewport,
          canvas,
        }).promise
      } catch {
        pageBad(pageNumber, '渲染失败，页面可能已损坏。')
      }
      const jpeg = canvas.toBuffer('image/jpeg', 90)
      return {
        bytes: jpeg,
        width,
        height,
        rotation: normalizeRotation(page.rotate),
        orientation: orientationFor(base.width, base.height),
        sourceWidth: base.width,
        sourceHeight: base.height,
      }
    } finally {
      canvas.width = 1
      canvas.height = 1
    }
  } finally {
    page.cleanup?.()
  }
}

export function renderPdfPages(bytes: Buffer, numbers: readonly number[], mode: 'cover' | 'page') {
  const unique = new Set(numbers)
  return serializedRender(async () => {
    const pages = new Map<number, RenderedPage>()
    if (!unique.size) return pages
    const { task, doc } = await openPdfJs(bytes, 'source.pdf')
    try {
      for (const number of unique) pages.set(number, await renderDocumentPage(doc, number, mode))
      return pages
    } finally {
      await task.destroy().catch(() => undefined)
    }
  })
}

export async function renderPdfPage(
  bytes: Buffer,
  pageNumber: number,
  mode: 'cover' | 'page',
): Promise<RenderedPage> {
  return (await renderPdfPages(bytes, [pageNumber], mode)).get(pageNumber)!
}
