import { basename } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { sourceAssetFor } from './cy-book-source.ts'
import type { PdfPageInfo } from '../books/types.ts'
import type { AdapterContext, AdapterResult, MigrationDeps } from './adapter-types.ts'
import { manifestFile, metrics, preservedResult, rejectedResult, target } from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import { normalizeBookState } from './cy-book-state.ts'
import type { CatalogFile } from './catalog-types.ts'
import { ownerNamespaceFor } from './types.ts'
import { readZip } from './zip.ts'
import {
  dateOr,
  isRecord,
  recordArray,
  safeFieldPath,
  sanitizeValue,
  sha256,
  stringArray,
  text,
} from './util.ts'

function fileNamed(files: readonly CatalogFile[], name: string): CatalogFile | null {
  return files.find((file) => basename(file.name) === name) ?? null
}

async function readJson(file: CatalogFile | null): Promise<unknown> {
  if (!file) return null
  const bytes = await readVerifiedSourceFile(file)
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown
  } catch {
    return null
  }
}

function pageNumber(file: CatalogFile): number | null {
  const match = /(?:^|\/)(?:page-)?(\d+)\.(?:jpe?g|png)$/iu.exec(file.relativePath)
  if (match === null) return null
  const page = Number(match[1])
  return Number.isSafeInteger(page) && page > 0 ? page : null
}

function orientation(width: number, height: number): PdfPageInfo['orientation'] {
  if (width === height) return 'square'
  return width > height ? 'landscape' : 'portrait'
}

function rotationOf(angle: number): number {
  const normalized = (((Math.round(angle / 90) * 90) % 360) + 360) % 360
  return normalized
}

async function pdfPages(bytes: Buffer): Promise<PdfPageInfo[]> {
  const document = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  return document.getPages().map((page, index) => {
    const width = page.getWidth()
    const height = page.getHeight()
    return {
      page: index + 1,
      text: '',
      rotation: rotationOf(page.getRotation().angle),
      orientation: orientation(width, height),
      width,
      height,
    }
  })
}

function mergePageText(
  pdf: readonly PdfPageInfo[],
  rawPages: readonly Record<string, unknown>[],
): PdfPageInfo[] {
  return pdf.map((page, index) => {
    const raw = rawPages.find((item) => item.page === page.page) ?? rawPages[index] ?? {}
    return {
      ...page,
      text: typeof raw.text === 'string' ? raw.text : '',
      rotation:
        typeof raw.rotation === 'number' && [0, 90, 180, 270].includes(raw.rotation)
          ? raw.rotation
          : page.rotation,
    }
  })
}

function renderFile(file: CatalogFile): boolean {
  return /(?:^|\/)renders\//iu.test(file.relativePath)
}

function importCyZip(context: AdapterContext, bytes: Buffer): AdapterResult {
  let members: Map<string, Buffer>
  try {
    members = readZip(bytes)
  } catch {
    return rejectedResult({ unit: context.unit, reasonCodes: ['ARCHIVE_INVALID'] })
  }
  const data = members.get('project/data.json')
  if (data === undefined) return preservedResult({ unit: context.unit, reasonCodes: ['CY_DATA_MISSING'] })
  let parsed: unknown
  try {
    parsed = JSON.parse(data.toString('utf8')) as unknown
  } catch {
    return preservedResult({ unit: context.unit, reasonCodes: ['CY_DATA_UNPARSEABLE'] })
  }
  return describeZip(context, members, isRecord(parsed) ? parsed : {})
}

function describeZip(
  context: AdapterContext,
  members: Map<string, Buffer>,
  value: Record<string, unknown>,
): AdapterResult {
  const sanitized = sanitizeValue(value)
  const scenes = recordArray(value.scenes)
  const audio = typeof value.audio === 'string' ? basename(value.audio) : null
  const audioMember = audio === null ? null : `project/public/${audio}`
  const mediaMembers = [...members.keys()].filter((name) => name.startsWith('project/public/'))
  const missing = audioMember !== null && !members.has(audioMember) ? [sha256(audioMember).slice(0, 24)] : []
  const unmapped = sanitized.excludedFields.map(safeFieldPath)
  return preservedResult({
    unit: context.unit,
    metrics: metrics([
      ['archives', 1],
      ['scenes', scenes.length],
      ['media_members', mediaMembers.length],
      ['audio_members', audioMember !== null && members.has(audioMember) ? 1 : 0],
      ['missing_media', missing.length],
    ]),
    missingReferenceDigests: missing,
    unmappedFields: unmapped,
    reasonCodes: ['CY_ZIP_CANDIDATE_PRESERVED', 'SOURCE_PDF_NOT_IN_EXPORT'],
    credentialBearing: sanitized.credentialBearing,
  })
}

async function savePageImages(input: {
  context: AdapterContext
  bookId: string
  coverPage: number
  pages: readonly PdfPageInfo[]
}): Promise<number> {
  const { context, bookId, coverPage, pages } = input
  const store = context.deps.books
  if (store === undefined) return 0
  let saved = 0
  for (const file of context.unit.files) {
    const page = pageNumber(file)
    if (page === null || page > pages.length) continue
    const size = pages[page - 1]
    if (size === undefined) continue
    const variant = page === coverPage ? 'cover' : 'page'
    const existing = await store.findPageImage({ bookId, page, variant })
    if (existing !== null) continue
    const bytes = await readVerifiedSourceFile(file)
    await store.savePageImage({
      bookId,
      page,
      variant,
      width: size.width,
      height: size.height,
      sha256: sha256(bytes),
      byteSize: bytes.byteLength,
      data: bytes,
      now: context.now,
    })
    saved += 1
  }
  return saved
}

async function readDirectory(context: AdapterContext) {
  const bookFile = fileNamed(context.unit.files, 'book.json')
  const pagesFile = fileNamed(context.unit.files, 'pages.json')
  const sourceFile = fileNamed(context.unit.files, 'source.pdf')
  const sourceBytes = sourceFile === null ? null : await readVerifiedSourceFile(sourceFile)
  const rawPages = recordArray(await readJson(pagesFile))
  const bookRaw = await readJson(bookFile)
  const bookObject = isRecord(bookRaw) ? bookRaw : null
  const pageCount = typeof bookObject?.pageCount === 'number' ? bookObject.pageCount : rawPages.length
  const baseMetrics = metrics([
    ['books', bookObject === null ? 0 : 1],
    ['pages', pageCount],
    ['ideas', recordArray(bookObject?.ideas).length],
    ['drafts', recordArray(bookObject?.drafts).length],
    ['assets', recordArray(bookObject?.assets).length],
    ['render_files', context.unit.files.filter(renderFile).length],
  ])
  return { bookObject, sourceBytes, rawPages, pageCount, baseMetrics }
}

async function prepareBook(context: AdapterContext) {
  const { bookObject, sourceBytes, rawPages, pageCount, baseMetrics } = await readDirectory(context)
  const preserve = (...reasonCodes: string[]) =>
    preservedResult({ unit: context.unit, metrics: baseMetrics, reasonCodes })
  if (bookObject === null || sourceBytes === null || pageCount < 1 || rawPages.length !== pageCount)
    return { error: preserve('INCOMPLETE_BOOK_DIRECTORY', 'ORIGINAL_RETAINED') }
  let pdf: PdfPageInfo[]
  try {
    pdf = mergePageText(await pdfPages(sourceBytes), rawPages)
  } catch {
    return { error: preserve('BOOK_PDF_UNREADABLE', 'ORIGINAL_RETAINED') }
  }
  if (pdf.length !== pageCount) return { error: preserve('BOOK_PAGE_COUNT_MISMATCH') }
  return { bookObject, sourceBytes, pdf, baseMetrics }
}

type PreparedBook = Extract<Awaited<ReturnType<typeof prepareBook>>, { pdf: PdfPageInfo[] }>
type Books = NonNullable<MigrationDeps['books']>

async function saveBook(context: AdapterContext, store: Books, book: PreparedBook) {
  const { bookObject, sourceBytes, pdf } = book
  const pageCount = pdf.length
  const bookId = sha256(`book:${manifestFile(context.unit).sourceKey}`).slice(0, 16)
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'cy'),
    workbench: 'cy' as const,
  }
  const existing = await store.detail(scope, bookId).catch(() => null)
  const sourceAsset =
    existing === null ? await sourceAssetFor({ context, bookId, bytes: sourceBytes }).catch(() => null) : null
  if (existing === null && sourceAsset === null) return null
  const now = dateOr(bookObject.created, context.now)
  const coverPage = coverPageOf(bookObject.coverPage, pageCount)
  if (sourceAsset !== null) {
    await store.create({
      scope,
      id: bookId,
      title: text(bookObject.title, bookId),
      originalName: text(bookObject.originalName, 'source.pdf'),
      author: text(bookObject.author, 'unknown'),
      pageCount,
      dailyAnchor: now,
      keywords: stringArray(bookObject.keywords).slice(0, 8),
      source: sourceAsset,
      createdByUserId: context.scope.userId,
      now,
      pages: pdf,
    })
  }
  const savedImages = await savePageImages({ context, bookId, coverPage, pages: pdf })
  const normalized = normalizeBookState(bookObject, text(bookObject.updated, now.toISOString()))
  const currentStudio = await store.studio(scope, bookId)
  if (currentStudio === null) await store.saveStudio(scope, bookId, 0, normalized.state)
  return { bookId, sourceAsset, savedImages, normalized }
}

function coverPageOf(value: unknown, count: number) {
  return typeof value === 'number' && value >= 1 && value <= count ? value : 1
}

async function importBookDirectory(context: AdapterContext): Promise<AdapterResult> {
  const book = await prepareBook(context)
  if (book.error) return book.error
  const { baseMetrics, bookObject } = book
  const { unit } = context
  const store = context.deps.books
  if (!store) return preservedResult({ unit, metrics: baseMetrics, reasonCodes: ['STORE_UNAVAILABLE'] })
  const saved = await saveBook(context, store, book)
  if (!saved) return preservedResult({ unit, metrics: baseMetrics, reasonCodes: ['BOOK_SOURCE_UNAVAILABLE'] })
  const { bookId, sourceAsset, savedImages, normalized } = saved
  const sourceKey = manifestFile(unit).sourceKey
  const status = sourceAsset === null ? 'reused' : 'created'
  const reasonCodes = ['BOOK_MAPPED', 'STUDIO_STATE_MAPPED']
  const targets = [target('book', bookId, status, 'retained')]
  if (sourceAsset !== null) targets.push(target('asset', sourceAsset.assetId, 'created', 'removed'))
  return {
    status: 'mapped',
    metrics: {
      ...baseMetrics,
      page_images_saved: savedImages,
      ideas_mapped: normalized.ideas,
      drafts_mapped: normalized.drafts,
      assets_preserved: recordArray(bookObject.assets).length,
    },
    targets,
    mappings: [{ sourceKey, targetKind: 'book', targetId: bookId, status, reasonCodes }],
    fileOutcomes: context.unit.files.map((file) => ({
      sourceKey: file.sourceKey,
      disposition: file.sourceKey === sourceKey || file.name === 'source.pdf' ? 'mapped' : 'raw_preserved',
      reasonCodes: ['BOOK_MAPPED', 'ORIGINAL_RETAINED'],
      ...(file.sourceKey === sourceKey ? { targetKind: 'book', targetId: bookId } : {}),
    })),
    missingReferenceDigests: [],
    unmappedFields: normalized.unmappedFields,
    reasonCodes,
    originalPreserved: true,
  }
}

export async function runCyBookAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  const bytes = await readVerifiedSourceFile(file)
  if (file.extension === 'zip') return importCyZip(context, bytes)
  return importBookDirectory(context)
}
