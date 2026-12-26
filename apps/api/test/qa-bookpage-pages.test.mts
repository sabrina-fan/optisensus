import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { studioPdf } from './support/book-studio-fixture.mts'
import { inspectPdf, renderPdfPages, renderPdfPage } from '../src/books/pdf.ts'
import type { BookDetailRecord } from '../src/books/types.ts'
const { studioPages } = (await import(
  new URL('../dist/book-studio-pages.js', import.meta.url).href
)) as typeof import('../src/book-studio-pages.ts')
const scope = { workspaceId: 'workspace', ownerNamespace: 'test', workbench: 'cy' as const, userId: 'actor' }
const bytes = studioPdf()
const assets = { readSource: async () => bytes }
async function detail(): Promise<BookDetailRecord> {
  const { pages, pageCount } = await inspectPdf(bytes, 'test.pdf')
  const source = {
    assetId: 'asset',
    versionLinkId: 'link',
    versionId: 'v1',
    referenceId: 'ref',
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length,
    contentType: 'application/pdf',
    fileName: 'test.pdf',
  }
  return {
    pages,
    book: {
      ...scope,
      id: 'book',
      title: '测试',
      originalName: 'test.pdf',
      author: '',
      version: 1,
      pageCount,
      coverPage: 2,
      dailyEnabled: false,
      dailyTime: '',
      dailyAnchor: '',
      keywords: [],
      stage: '',
      busy: false,
      error: '',
      source,
      createdByUserId: scope.userId,
      createdAt: '',
      updatedAt: '',
    },
  }
}

test('CY-011 页码与选稿、元数据或空间不一致时拒绝提供图像', async () => {
  const record = await detail()
  const draft = { category: 'pages' as const, pageRefs: [4, 5] }
  const scenes = [
    { page: 4, motion: 'type-reveal' },
    { page: 5, motion: 'branch-map' },
  ]
  const mismatch = { code: 'BOOK_SOURCE_VERSION_MISMATCH' }
  await assert.rejects(studioPages(assets, scope, record, draft, [...scenes].reverse()), mismatch)
  await assert.rejects(studioPages(assets, { ...scope, workspaceId: 'other' }, record, draft, scenes), {
    code: 'BOOK_NOT_FOUND',
  })
  record.pages[4]!.rotation = 90
  await assert.rejects(studioPages(assets, scope, record, draft, scenes), mismatch)
})

test('CY-012 纯样式不需要源文件，翻页需要封面和正文，live 只需要正文', async () => {
  const record = await detail()
  const draft = { category: 'code' as const, pageRefs: [4] }
  const denied = {
    readSource: async () => {
      throw new Error('拒绝读取')
    },
  }
  const styles = [
    'branch-map',
    'step-route',
    'split-compare',
    'keyword-stack',
    'timeline-path',
    'grid-explode',
  ].map((motion) => ({ motion, page: 4 }))
  assert.equal(await studioPages(denied, scope, record, draft, styles), undefined)
  const shots = [{ motion: 'page-turn', page: 4 }, ...styles, { motion: 'book-close', page: 4 }]
  const mixed = await studioPages(assets, scope, record, draft, shots)
  assert.ok(mixed)
  assert.deepEqual(new Set(mixed.images.keys()), new Set([2, 4]))
  const live = await studioPages(assets, scope, record, { ...draft, category: 'live' }, shots)
  assert.ok(live)
  assert.deepEqual([...live.images.keys()], [4])
})

test('CY-015 并行请求的重复书页只返回一份，中途越界后后续批次仍可渲染', async () => {
  const bad = assert.rejects(renderPdfPages(bytes, [1, 7], 'page'), { code: 'BOOK_PAGE_OUT_OF_RANGE' })
  const [, a, b] = await Promise.all([
    bad,
    renderPdfPages(bytes, [2, 4, 2], 'page'),
    renderPdfPages(bytes, [5, 4, 5], 'page'),
  ])
  assert.deepEqual([...a.keys()], [2, 4])
  assert.deepEqual([...b.keys()], [5, 4])
  assert.deepEqual(a.get(4), b.get(4))
  assert.deepEqual(a.get(2), await renderPdfPage(bytes, 2, 'page'))
})
