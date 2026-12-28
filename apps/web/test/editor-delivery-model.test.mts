import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bookSummaryOf,
  defaultHandoffForm,
  deliveryExportKindLabel,
  deliveryExportStatusLabel,
  deliverySourceKindLabel,
  extractDownloadName,
  formatByteSize,
  handoffPayloadOf,
  handoffRelationLabel,
  parseExport,
  parseExportList,
  parseHandoffList,
  parseHandoffResult,
  parseRetryResult,
  projectEditorHref,
} from '../lib/editor-delivery-model.ts'

const digest = 'a'.repeat(64)

const asset = {
  assetId: 'ast_1',
  versionId: 'av_1',
  name: '源视频',
  kind: 'video' as const,
  contentType: 'video/mp4',
  fileName: 'source.mp4',
  sha256: digest,
  byteSize: 2048,
}

const snapshot = {
  formatVersion: 1,
  source: { nodeId: 'video-main', asset, width: 320, height: 568, fps: 24, frameCount: 48 },
  audio: {
    trackId: 'audio-original',
    source: 'original',
    assetId: 'ast_1',
    versionId: 'av_1',
    fileName: 'source.mp4',
    preserved: true,
  },
  replacements: [],
  subtitles: [],
}

const summary = {
  revision: 1,
  kind: 'revision',
  description: '替换首秒 · 保留原音轨',
  createdAt: '2026-12-24T00:00:00.000Z',
  createdByUserId: 'user-1',
  durationSeconds: 2,
  width: 320,
  height: 568,
  fps: 24,
  frameCount: 48,
  source: { assetId: 'ast_1', versionId: 'av_1', name: '源视频', kind: 'video' },
  audio: { ...snapshot.audio },
  replacementCount: 0,
  replacements: [],
  subtitleCount: 0,
  subtitles: [],
}

const handoff = {
  id: 'handoff-1',
  sourceKind: 'book-draft',
  sourceId: 'draft-1',
  sourceVersion: 2,
  sourceTitle: '图书草稿任务',
  sourceProjectId: 'prj_source',
  sourceAsset: asset,
  targetProjectId: 'prj_target',
  targetProjectName: '交接工程 A',
  metadata: {
    module: 'book-draft',
    book: { bookId: 'abcdef0123456789', title: '合成图书', version: 1, pageCount: 6, coverPage: 1 },
  },
  createdAt: '2026-12-24T00:00:00.000Z',
  createdByUserId: 'user-1',
  relation: 'source',
}

const editorState = {
  initialized: true,
  currentRevision: 0,
  revisions: [summary],
  active: { revision: 0, summary, snapshot, preview: {} },
  assets: [],
  capabilities: { canWrite: true },
}

const exportItem = {
  id: 'item-1',
  kind: 'video',
  status: 'failed',
  fileName: 'video.mp4',
  contentType: 'video/mp4',
  byteSize: null,
  sha256: null,
  platformVersionId: null,
  errorCode: 'EXPORT_RENDER_FAILED',
  errorMessage: '成片渲染失败',
  attemptCount: 1,
  createdAt: '2026-12-24T00:00:00.000Z',
  updatedAt: '2026-12-24T00:00:01.000Z',
}

const exported = {
  id: 'export-1',
  projectId: 'prj_target',
  revision: 1,
  createdAt: '2026-12-24T00:00:00.000Z',
  createdByUserId: 'user-1',
  summary,
  snapshot,
  items: [exportItem],
}

test('交接响应解析：创建/复用、列表与图书元数据', () => {
  const result = parseHandoffResult({
    status: 'ok',
    reused: true,
    handoff,
    project: { id: 'prj_target', name: '交接工程 A', canWrite: true },
    editor: editorState,
  })
  assert.equal(result.reused, true)
  assert.equal(result.handoff.targetProjectId, 'prj_target')
  assert.equal(result.handoff.metadata.book?.title, '合成图书')
  assert.equal(result.editor.currentRevision, 0)

  const listed = parseHandoffList({ status: 'ok', projectId: 'prj_source', handoffs: [handoff] })
  assert.equal(listed.projectId, 'prj_source')
  assert.equal(listed.handoffs.length, 1)
  assert.equal(listed.handoffs[0]?.relation, 'source')

  const broken = parseHandoffList({ status: 'ok', projectId: 'prj_source', handoffs: [] })
  assert.deepEqual(broken.handoffs, [])
  assert.throws(
    () =>
      parseHandoffResult({
        status: 'ok',
        reused: false,
        handoff,
        project: { id: 'prj_other', name: '不一致', canWrite: true },
        editor: editorState,
      }),
    /工程交接响应异常：project/u,
  )
  assert.throws(() => parseHandoffList({ status: 'error' }), /交接记录响应异常/u)
  assert.throws(() => parseHandoffList({ status: 'ok', projectId: 'p', handoffs: 'bad' }), /handoffs/u)
})

test('交接响应拒绝非法来源类型、关系与图书字段', () => {
  assert.throws(
    () =>
      parseHandoffList({
        status: 'ok',
        projectId: 'p',
        handoffs: [{ ...handoff, sourceKind: 'unknown' }],
      }),
    /sourceKind/u,
  )
  assert.throws(
    () =>
      parseHandoffList({
        status: 'ok',
        projectId: 'p',
        handoffs: [{ ...handoff, relation: 'sideways' }],
      }),
    /relation/u,
  )
  assert.throws(
    () =>
      parseHandoffList({
        status: 'ok',
        projectId: 'p',
        handoffs: [
          {
            ...handoff,
            metadata: { module: 'book-draft', book: { ...handoff.metadata.book, pageCount: '6' } },
          },
        ],
      }),
    /pageCount/u,
  )
  assert.throws(
    () =>
      parseHandoffList({
        status: 'ok',
        projectId: 'p',
        handoffs: [{ ...handoff, sourceAsset: { ...asset, kind: 'audio' } }],
      }),
    /sourceAsset/u,
  )
})

test('导出响应解析：记录、历史与重试结果', () => {
  const parsed = parseExport({ status: 'ok', export: exported })
  assert.equal(parsed.items[0]?.errorCode, 'EXPORT_RENDER_FAILED')
  assert.equal(parsed.items[0]?.byteSize, null)
  assert.equal(parsed.snapshot.source.frameCount, 48)

  const history = parseExportList({ status: 'ok', exports: [exported] })
  assert.equal(history.length, 1)
  assert.equal(history[0]?.revision, 1)

  const retried = parseRetryResult({
    status: 'ok',
    item: { ...exportItem, status: 'ready', byteSize: 4096, sha256: digest },
    export: { ...exported, items: [{ ...exportItem, status: 'ready' }] },
  })
  assert.equal(retried.item.status, 'ready')
  assert.equal(retried.export.items[0]?.status, 'ready')

  assert.throws(() => parseExport({ status: 'error' }), /导出记录响应异常/u)
  assert.throws(
    () => parseExport({ status: 'ok', export: { ...exported, items: [{ ...exportItem, kind: 'pdf' }] } }),
    /kind/u,
  )
  assert.throws(
    () => parseExport({ status: 'ok', export: { ...exported, items: [{ ...exportItem, status: 'done' }] } }),
    /status/u,
  )
  assert.throws(() => parseExport({ status: 'ok', export: { ...exported, revision: '1' } }), /revision/u)
  assert.throws(() => parseExportList({ status: 'ok', exports: {} }), /exports/u)
  assert.throws(() => parseRetryResult({ status: 'ok', item: exportItem, export: null }), /export/u)
})

test('交接表单默认值与载荷：自动剪辑与图书草稿', () => {
  const form = defaultHandoffForm('源工程')
  assert.equal(form.sourceKind, 'auto-edit')
  assert.equal(form.sourceTitle, '源工程')
  assert.equal(form.width, 1080)
  assert.equal(form.frameCount, 60)

  const auto = handoffPayloadOf(
    { ...form, sourceId: ' auto-1 ', sourceVersion: 3, initialSubtitle: ' 开场 ', projectName: ' 交接工程 ' },
    { id: 'ast_1', versionId: 'av_1' },
  )
  assert.equal(auto.sourceKind, 'auto-edit')
  assert.equal(auto.sourceId, 'auto-1')
  assert.equal(auto.sourceTitle, '源工程')
  assert.equal(auto.sourceAsset.assetId, 'ast_1')
  assert.equal(auto.bookId, undefined)
  assert.equal(auto.projectName, '交接工程')
  assert.deepEqual(auto.subtitles, [{ fromFrame: 0, toFrame: 30, text: '开场' }])

  const book = handoffPayloadOf(
    {
      ...form,
      sourceKind: 'book-draft',
      sourceId: 'draft-1',
      sourceTitle: '   ',
      sourceVersion: 2,
      width: 320,
      height: 568,
      fps: 24,
      frameCount: 48,
      bookId: ' abcdef0123456789 ',
      initialSubtitle: '短字幕',
    },
    { id: 'ast_1', versionId: 'av_1' },
  )
  assert.equal(book.sourceTitle, 'draft-1')
  assert.equal(book.bookId, 'abcdef0123456789')
  assert.equal(book.subtitles[0]?.toFrame, 24)
  assert.equal(book.projectName, undefined)
  assert.equal(
    handoffPayloadOf({ ...form, sourceId: 'x', initialSubtitle: '  ' }, { id: 'a', versionId: 'v' }).subtitles
      .length,
    0,
  )
})

test('展示文案、字节格式、工程链接与下载文件名', () => {
  assert.equal(deliverySourceKindLabel('auto-edit'), '自动剪辑')
  assert.equal(deliverySourceKindLabel('book-draft'), '图书草稿')
  assert.equal(deliveryExportKindLabel('video'), '成片 MP4')
  assert.equal(deliveryExportKindLabel('subtitle'), '字幕 SRT')
  assert.equal(deliveryExportKindLabel('project'), '工程 ZIP')
  assert.equal(deliveryExportStatusLabel('ready'), '已就绪')
  assert.equal(deliveryExportStatusLabel('failed'), '失败')
  assert.equal(deliveryExportStatusLabel('pending'), '等待中')
  assert.equal(handoffRelationLabel('source'), '来源工程')
  assert.equal(handoffRelationLabel('target'), '交接工程')
  assert.equal(handoffRelationLabel('both'), '来源与交接')
  assert.equal(formatByteSize(null), '—')
  assert.equal(formatByteSize(512), '512 B')
  assert.equal(formatByteSize(2048), '2.0 KB')
  assert.equal(formatByteSize(3 * 1024 * 1024), '3.0 MB')
  assert.equal(
    bookSummaryOf({ bookId: 'id1', title: '书', version: 2, pageCount: 6, coverPage: 3 }),
    '图书《书》· 编号 id1 · 版本 2 · 6 页 · 封面第 3 页',
  )
  assert.equal(projectEditorHref('ws 1', 'prj/2'), '/workbench/cy/projects/prj%2F2/editor?workspaceId=ws%201')
  assert.equal(extractDownloadName('attachment; filename="video.mp4"', 'fallback.bin'), 'video.mp4')
  assert.equal(extractDownloadName('attachment; filename="../evil"', 'fallback.bin'), 'fallback.bin')
  assert.equal(extractDownloadName(null, 'fallback.bin'), 'fallback.bin')
})

test('导出回执不能把错误尺寸、方向或未知规格显示为已选高清成片', () => {
  const parse = (output: unknown) => parseExport({ status: 'ok', export: { ...exported, output } })
  const hd = { resolution: '720p', width: 720, height: 1280 }
  assert.deepEqual(parse(hd).output, hd)
  for (const output of [
    { ...hd, width: 719 },
    { ...hd, resolution: '1080p' },
    { ...hd, width: 1280, height: 720 },
    { ...hd, resolution: '4k' },
  ]) {
    assert.throws(() => parse(output), /成片规格/u)
  }
})
