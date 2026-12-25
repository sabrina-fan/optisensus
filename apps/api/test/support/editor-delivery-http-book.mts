import assert from 'node:assert/strict'
import { uploadNewAsset } from './assets-http-flow.mts'
import { importBook } from './book-http-client.mts'
import { sixPagePdf } from './book-pdf-fixture.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { editorStateOf, requestEditor, saveEditorRevision, type EditorGroup } from './editor-http-flow.mts'
import {
  assertDownloadHeaders,
  createDeliveryGroup,
  deliveryMedia,
  downloadExportItem,
  errorOf,
  exportListOf,
  exportOf,
  extractAndVerifyPackage,
  handoffListOf,
  handoffPayloadOf,
  handoffResultOf,
  itemOf,
  listedProjectIds,
  probeVideoBytes,
  targetEditorOf,
  type DeliveryMedia,
  type ExportView,
  type HandoffPayload,
  type PackageManifest,
} from './editor-delivery-fixtures.mts'

const DRAFT_TASK = {
  kind: 'book-draft' as const,
  id: 'draft-task-1',
  version: 1,
  title: 'Synthetic Six Page Book',
}

type BookDraft = Awaited<ReturnType<typeof importBook>>
type BookVerifyEnv = {
  ctx: FlowContext
  target: EditorGroup
  media: DeliveryMedia
  task: NonNullable<PackageManifest['sourceTask']>
}

function bookTaskOf(book: BookDraft): NonNullable<PackageManifest['sourceTask']> {
  return {
    ...DRAFT_TASK,
    title: book.title,
    book: {
      bookId: book.id,
      title: book.title,
      version: book.version,
      pageCount: book.pageCount,
      coverPage: book.coverPage,
    },
  }
}

async function verifyBookRejection(
  ctx: FlowContext,
  origin: EditorGroup,
  payload: Record<string, unknown>,
  expectedProjects: number,
): Promise<void> {
  const missingBook = await requestEditor(ctx, origin.group, origin.project.id, '/handoffs', {
    method: 'POST',
    body: { ...payload, sourceId: 'draft-missing-book', bookId: 'missing_book_id' },
  })
  await errorOf(missingBook, {
    status: 404,
    code: 'HANDOFF_BOOK_NOT_FOUND',
    includes: '图书草稿',
  })
  const listed = await listedProjectIds(ctx, origin.group)
  assert.equal(listed.length, expectedProjects)
  const handoffs = handoffListOf(await requestEditor(ctx, origin.group, origin.project.id, '/handoffs'))
  assert.equal(handoffs.length, 1)
}

async function bookDownload(env: BookVerifyEnv, export1: ExportView, kind: 'video' | 'subtitle' | 'project') {
  const response = await downloadExportItem(env.ctx, env.target.group, {
    projectId: env.target.project.id,
    exportId: export1.id,
    itemId: itemOf(export1, kind).id,
  })
  assertDownloadHeaders(response, {
    contentType:
      kind === 'video' ? 'video/mp4' : kind === 'subtitle' ? 'application/x-subrip' : 'application/zip',
    kind,
    fileName: itemOf(export1, kind).fileName,
  })
  return response
}

async function verifyBookDownloads(
  env: BookVerifyEnv,
  export1: ExportView,
): Promise<{ srt: Buffer; zipBytes: Buffer }> {
  const mp4 = await bookDownload(env, export1, 'video')
  const probe = await probeVideoBytes(mp4.bytes)
  assert.equal(probe.video.codec, 'h264')
  assert.equal(probe.video.width, 320)
  assert.equal(probe.video.height, 568)
  assert.equal(probe.video.frames, 48)
  assert.equal(probe.hasAudio, true)
  const srtRes = await bookDownload(env, export1, 'subtitle')
  assert.equal(
    srtRes.bytes.toString('utf8'),
    '1\n00:00:00,000 --> 00:00:00,500\n图书初改\n\n2\n00:00:01,000 --> 00:00:01,500\n第二句\n',
  )
  const zipRes = await bookDownload(env, export1, 'project')
  const pkg = await extractAndVerifyPackage({
    zipBytes: zipRes.bytes,
    revision: 1,
    exportId: export1.id,
    sourceBytes: env.media.sourceMp4,
    replacementBytes: env.media.sourceImage,
    expectedSubtitleText: '图书初改',
    sourceTask: env.task,
  })
  assert.equal(pkg.manifest.snapshot.subtitles.length, 2)
  return { srt: srtRes.bytes, zipBytes: zipRes.bytes }
}

async function saveSecondBookRevision(env: BookVerifyEnv, export1: ExportView): Promise<ExportView> {
  const replacement = export1.snapshot.replacements[0]!
  const second = await saveEditorRevision(env.ctx, env.target, {
    expectedRevision: 1,
    replacements: [
      {
        fromFrame: 0,
        toFrame: 12,
        assetId: replacement.asset.assetId,
        versionId: replacement.asset.versionId,
      },
    ],
    subtitles: [
      { fromFrame: 0, toFrame: 12, text: '图书再改' },
      { fromFrame: 24, toFrame: 36, text: '第二句' },
    ],
  })
  assert.equal(second.status, 201, `图书工程第二次修订失败: ${second.text}`)
  const reloaded = editorStateOf(
    await requestEditor(env.ctx, env.target.group, env.target.project.id, ''),
    200,
  )
  assert.equal(reloaded.currentRevision, 2)
  assert.equal(reloaded.active?.snapshot.subtitles[0]?.text, '图书再改')
  const export2 = exportOf(
    await requestEditor(env.ctx, env.target.group, env.target.project.id, '/exports', {
      method: 'POST',
      body: {},
    }),
    201,
  )
  assert.equal(export2.revision, 2)
  for (const item of export2.items) assert.equal(item.status, 'ready')
  return export2
}

async function verifyBookReExportDownloads(env: BookVerifyEnv, export2: ExportView): Promise<void> {
  const zip2 = await downloadExportItem(env.ctx, env.target.group, {
    projectId: env.target.project.id,
    exportId: export2.id,
    itemId: itemOf(export2, 'project').id,
  })
  await extractAndVerifyPackage({
    zipBytes: zip2.bytes,
    revision: 2,
    exportId: export2.id,
    sourceBytes: env.media.sourceMp4,
    replacementBytes: env.media.sourceImage,
    expectedSubtitleText: '图书再改',
    sourceTask: env.task,
  })
}

async function verifyBookHistory(
  env: BookVerifyEnv,
  export1: ExportView,
  firstBytes: { srt: Buffer; zipBytes: Buffer },
): Promise<void> {
  const history = exportListOf(
    await requestEditor(env.ctx, env.target.group, env.target.project.id, '/exports'),
  )
  assert.equal(history.length, 2)
  assert.deepEqual(
    history.map((entry) => entry.revision).sort((a, b) => a - b),
    [1, 2],
  )
  const historicalZip = await downloadExportItem(env.ctx, env.target.group, {
    projectId: env.target.project.id,
    exportId: export1.id,
    itemId: itemOf(export1, 'project').id,
  })
  assert.deepEqual(historicalZip.bytes, firstBytes.zipBytes)
  const historicalSrt = await downloadExportItem(env.ctx, env.target.group, {
    projectId: env.target.project.id,
    exportId: export1.id,
    itemId: itemOf(export1, 'subtitle').id,
  })
  assert.deepEqual(historicalSrt.bytes, firstBytes.srt)
}

async function verifyBookReExport(
  env: BookVerifyEnv,
  export1: ExportView,
  firstBytes: { srt: Buffer; zipBytes: Buffer },
): Promise<void> {
  const export2 = await saveSecondBookRevision(env, export1)
  await verifyBookReExportDownloads(env, export2)
  await verifyBookHistory(env, export1, firstBytes)
}

type BookSource = {
  origin: Awaited<ReturnType<typeof createDeliveryGroup>>
  media: DeliveryMedia
  book: BookDraft
  payload: HandoffPayload
}

async function seedBookSource(ctx: FlowContext): Promise<BookSource> {
  const origin = await createDeliveryGroup(ctx, 'bookdraft')
  const media = await deliveryMedia()
  const book = await importBook(ctx, origin.group, sixPagePdf(), 'draft.pdf')
  const source = await uploadNewAsset(ctx, origin.group, origin.project, {
    fileName: 'book-film.mp4',
    contentType: 'video/mp4',
    bytes: media.sourceMp4,
    name: '图书草稿成片',
    category: 'video',
    purpose: 'source',
  })
  const payload = handoffPayloadOf({
    kind: 'book-draft',
    sourceId: DRAFT_TASK.id,
    sourceTitle: book.title,
    asset: source.asset,
    version: source.version,
    bookId: book.id,
    projectName: '图书草稿交接工程',
  })
  return { origin, media, book, payload }
}

async function createBookHandoff(
  ctx: FlowContext,
  source: BookSource,
): Promise<{ created: ReturnType<typeof handoffResultOf>; expectedBook: Record<string, unknown> }> {
  const created = handoffResultOf(
    await requestEditor(ctx, source.origin.group, source.origin.project.id, '/handoffs', {
      method: 'POST',
      body: source.payload,
    }),
    201,
  )
  const expectedBook = {
    bookId: source.book.id,
    title: source.book.title,
    version: source.book.version,
    pageCount: source.book.pageCount,
    coverPage: source.book.coverPage,
  }
  assert.equal(created.reused, false)
  assert.equal(created.handoff.sourceKind, 'book-draft')
  assert.equal(created.handoff.sourceId, DRAFT_TASK.id)
  assert.equal(created.handoff.sourceTitle, source.book.title)
  assert.equal(created.handoff.sourceProjectId, source.origin.project.id)
  assert.equal(created.handoff.metadata.module, 'book-draft')
  assert.deepEqual(created.handoff.metadata.book, expectedBook)
  assert.equal(created.project.name, '图书草稿交接工程')
  assert.equal(created.editor.currentRevision, 0)
  assert.equal(created.editor.active?.snapshot.subtitles.length, 2)
  return { created, expectedBook }
}

async function assertBookHandoffLists(
  ctx: FlowContext,
  source: BookSource,
  target: EditorGroup,
  expectedBook: Record<string, unknown>,
): Promise<void> {
  const listed = await listedProjectIds(ctx, source.origin.group)
  assert.equal(listed.length, 2)
  assert.ok(listed.includes(source.origin.project.id) && listed.includes(target.project.id))
  const sourceHandoffs = handoffListOf(
    await requestEditor(ctx, source.origin.group, source.origin.project.id, '/handoffs'),
  )
  assert.equal(sourceHandoffs.length, 1)
  assert.deepEqual(sourceHandoffs[0]?.metadata.book, expectedBook)
  assert.equal(sourceHandoffs[0]?.relation, 'source')
  const targetHandoffs = handoffListOf(
    await requestEditor(ctx, source.origin.group, target.project.id, '/handoffs'),
  )
  assert.equal(targetHandoffs.length, 1)
  assert.equal(targetHandoffs[0]?.relation, 'target')
  assert.deepEqual(targetHandoffs[0]?.metadata.book, expectedBook)
}

async function editBookTarget(
  ctx: FlowContext,
  origin: BookSource['origin'],
  target: EditorGroup,
  media: DeliveryMedia,
): Promise<ExportView> {
  const image = await uploadNewAsset(ctx, origin.group, target.project, {
    fileName: 'book-replacement.png',
    contentType: 'image/png',
    bytes: media.sourceImage,
    name: '图书替换图',
    category: 'image',
    purpose: 'reference',
  })
  const saved = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [
      { fromFrame: 12, toFrame: 24, assetId: image.asset.id, versionId: image.version.versionId },
    ],
    subtitles: [
      { fromFrame: 0, toFrame: 12, text: '图书初改' },
      { fromFrame: 24, toFrame: 36, text: '第二句' },
    ],
  })
  assert.equal(saved.status, 201, `图书草稿保存修订失败: ${saved.text}`)
  const reloaded = editorStateOf(await requestEditor(ctx, origin.group, target.project.id, ''), 200)
  assert.equal(reloaded.currentRevision, 1)
  assert.equal(reloaded.active?.summary.replacementCount, 1)
  const export1 = exportOf(
    await requestEditor(ctx, origin.group, target.project.id, '/exports', {
      method: 'POST',
      body: {},
    }),
    201,
  )
  assert.equal(export1.revision, 1)
  for (const item of export1.items) {
    assert.equal(item.status, 'ready')
    assert.equal(item.errorCode, null)
  }
  return export1
}

async function assertRepeatedBookHandoff(
  ctx: FlowContext,
  source: BookSource,
  created: ReturnType<typeof handoffResultOf>,
  target: EditorGroup,
): Promise<void> {
  const repeated = handoffResultOf(
    await requestEditor(ctx, source.origin.group, source.origin.project.id, '/handoffs', {
      method: 'POST',
      body: source.payload,
    }),
    200,
  )
  assert.equal(repeated.reused, true)
  assert.equal(repeated.handoff.id, created.handoff.id)
  assert.equal(repeated.project.id, target.project.id)
  assert.equal(repeated.editor.currentRevision, 2)
  assert.equal(repeated.editor.revisions.length, 3)
  const finalProjects = await listedProjectIds(ctx, source.origin.group)
  assert.equal(finalProjects.length, 2)
}

export async function runBookDraftDeliveryScenario(ctx: FlowContext): Promise<void> {
  const source = await seedBookSource(ctx)
  const { created, expectedBook } = await createBookHandoff(ctx, source)
  const target = targetEditorOf(source.origin.group, created)
  await assertBookHandoffLists(ctx, source, target, expectedBook)
  await verifyBookRejection(ctx, source.origin, source.payload, 2)
  const export1 = await editBookTarget(ctx, source.origin, target, source.media)
  const task = bookTaskOf(source.book)
  const env: BookVerifyEnv = { ctx, target, media: source.media, task }
  const firstBytes = await verifyBookDownloads(env, export1)
  await verifyBookReExport(env, export1, firstBytes)
  await assertRepeatedBookHandoff(ctx, source, created, target)
}
