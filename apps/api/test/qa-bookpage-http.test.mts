import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { PDFDocument, rgb } from 'pdf-lib'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf, syntheticSpeechWav } from './support/book-studio-fixture.mts'
import {
  importStudioBook,
  fetchBytes,
  studioDetailOf,
  oneClickStudioDraft,
} from './support/book-studio-http-client.mts'
import { configureBook, configureBookOk } from './support/book-http-client.mts'
import {
  updateStudioDraft,
  approveStudioDraft,
  generateStudioLayouts,
  finalizeStudioDraft,
} from './support/book-studio-http-client.mts'
import { draftOf } from './support/book-studio-http-assert.mts'
import {
  batchCreation,
  batchOf,
  creationBookOf,
  creationResponseBody,
  createDraftWithAudio,
} from './support/book-studio-creation-http-support.mts'

const dir = new URL('../../../.cache/qa71/bookpage/', import.meta.url)
async function startHarness(t: TestContext) {
  await mkdir(dir, { recursive: true })
  const cache = await mkdtemp(fileURLToPath(new URL('cas-', dir)))
  t.after(() => rm(cache, { recursive: true, force: true }))
  const h = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_CREATION_CAS_ROOT: cache } })
  t.after(() => h.stop())
  return h
}
async function markedPdf() {
  const doc = await PDFDocument.load(studioPdf())
  for (const [i, page] of doc.getPages().entries()) {
    page.drawRectangle({ x: 0, y: 0, width: 600, height: 800, color: rgb(((i + 1) * 36) / 255, 0.64, 0.81) })
    page.drawText('PAGE 0' + (i + 1), { x: 64, y: 355, size: 96, color: rgb(1, 1, 1) })
  }
  return Buffer.from(await doc.save())
}
function pixels(name: string, frame = 0) {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-i',
      fileURLToPath(new URL(name, dir)),
      '-vf',
      'select=eq(n\\,' + frame + '),scale=108:192',
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { timeout: 20000 },
  )
}
function markerPixels(bytes: Buffer, page: number) {
  let count = 0
  for (let i = 0; i < bytes.length; i += 3) {
    if (
      Math.abs(bytes[i]! - page * 36) < 14 &&
      Math.abs(bytes[i + 1]! - 163) < 14 &&
      Math.abs(bytes[i + 2]! - 207) < 14
    )
      count++
  }
  return count
}
function checkPage(bytes: Buffer, page: number) {
  const count = markerPixels(bytes, page)
  assert.ok(count > 1300, 'P' + page + ' marker pixels: ' + count)
}
test('CY-011 混合镜头从正文切至封面，三套预览和批准帧一致', async (t) => {
  const h = await startHarness(t)
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'bookpage', 'cy')
  const pdf = await markedPdf()
  await writeFile(new URL('source.pdf', dir), pdf)
  const book = await importStudioBook(ctx, group, pdf)
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const saved = draftOf(studioDetailOf(await oneClickStudioDraft(ctx, group, book.id, draft.id)), draft.id)
  const { cut, frame, error } = await verifyFrames(saved)
  const invalid = await configureBook(ctx, group, book.id, { expectedVersion: book.version, coverPage: 7 })
  assert.equal(invalid.status, 400)
  assert.match(invalid.text, /BOOK_PAGE_OUT_OF_RANGE/u)
  const override = await finalizeStudioDraft(ctx, group, book.id, draft.id, { scenes: [{ page: 5 }] })
  assert.equal(override.status, 400)
  assert.match(override.text, /INVALID_BOOK_INPUT/u)
  const final = () => finalizeStudioDraft(ctx, group, book.id, draft.id)
  const replay = draftOf(studioDetailOf(await final()), draft.id)
  assert.equal(replay.exports.length, 2)
  assert.equal(replay.exports[1]!.sha256, saved.exports[0]!.sha256)
  await configureBookOk(ctx, group, book.id, { expectedVersion: book.version, coverPage: 3 })
  const stale = await final()
  assert.equal(stale.status, 409)
  assert.match(stale.text, /BOOK_LAYOUT_STALE/u)
  const layouts = () => generateStudioLayouts(ctx, group, book.id, draft.id)
  const changed = draftOf(studioDetailOf(await layouts()), draft.id)
  studioDetailOf(
    await approveStudioDraft(ctx, group, book.id, draft.id, { revision: changed.revision, option: 0 }),
  )
  const fresh = draftOf(studioDetailOf(await final()), draft.id)
  const exported = fresh.exports.find((entry) => entry.sha256 !== saved.exports[0]!.sha256)
  assert.ok(exported)
  await writeFile(new URL('changed.mp4', dir), (await fetchBytes(exported.playbackUrl!)).bytes)
  checkPage(pixels('changed.mp4', frame), 3)
  assert.ok(h.platform.markPendingDelete(book.source.versionId))
  for (const action of [final, layouts]) {
    const response = await action()
    assert.equal(response.status, 409)
    assert.match(response.text, /BOOK_SOURCE_VERSION_MISMATCH/u)
  }
  await writeFile(
    new URL('result.json', dir),
    JSON.stringify({ cut, frame, error, cover: [1, 3], revoked: 409 }),
  )
})

test('CY-012/CY-015 并行批量相同配音按不同类别出片，缓存不串页', async (t) => {
  const h = await startHarness(t)
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'pagebatch', 'cy')
  const book = await importStudioBook(ctx, group, await markedPdf())
  const mixed = await createDraftWithAudio(ctx, group, book.id)
  const pages = await createDraftWithAudio(ctx, group, book.id)
  studioDetailOf(
    await updateStudioDraft(ctx, group, book.id, pages.id, { revision: pages.revision, category: 'pages' }),
  )
  const items = Array.from({ length: 30 }, (_, i) => ({
    draftId: i % 2 ? pages.id : mixed.id,
    mode: 'pick',
    styleIds: ['STY-02'],
  }))
  const response = await batchCreation(ctx, group, book.id, { batchId: 'qa71-bookpage', items })
  assert.equal(response.status, 200)
  const batch = batchOf(creationResponseBody(response))
  const { concurrency, cas, completed, failed } = batch.summary
  await writeFile(new URL('batch.json', dir), JSON.stringify({ concurrency, cas, completed, failed }))
  assert.equal(completed, 30)
  assert.equal(failed, 0)
  assert.deepEqual(
    batch.items.map((item) => item.draftId),
    items.map((item) => item.draftId),
  )
  assert.ok(concurrency.peakActive >= 2 && concurrency.peakActive <= concurrency.maxParallel)
  assert.ok(cas && (cas.hits ?? 0) >= 12)
  const result = creationBookOf(response)
  for (const [i, id] of [mixed.id, pages.id].entries()) {
    const draft = result.drafts.find((d) => d.id === id)!
    assert.equal(draft.exports.length, 15)
    const entry = draft.exports.find((e) => e.id === batch.items[i]!.exportId)!
    assert.ok(draft.exports.every((e) => e.sha256 === entry.sha256))
    const name = 'batch-' + i + '.mp4'
    await writeFile(new URL(name, dir), (await fetchBytes(entry.playbackUrl!)).bytes)
    checkPage(pixels(name, 30), 4)
    checkPage(pixels(name, 210), i ? 4 : 1)
  }
})

test('CY-011 纯排版镜头清除前页，预览和成片均不叠加 PDF', async (t) => {
  const h = await startHarness(t)
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'styleonly', 'cy')
  const book = await importStudioBook(ctx, group, await markedPdf())
  const text = '今天天气很好。'
  const normalizedText = '今天天气很好'
  const draft = await createDraftWithAudio(ctx, group, book.id, syntheticSpeechWav(15), text.repeat(3))
  const sentences = [0, 1, 2].map((index) => ({
    index,
    text,
    simplifiedText: text,
    normalizedText,
    beginMs: index * 5000,
    endMs: (index + 1) * 5000,
    timingGap: false,
    timingReason: null,
    words: [],
  }))
  const transcript = sentences.map((s) => s.text).join('\n')
  h.simulator.setSpeechScenario({
    timeline: {
      schemaVersion: '1.0',
      text: transcript,
      simplifiedText: transcript,
      normalizedText: normalizedText.repeat(3),
      sentences,
      timingGaps: sentences.map(({ index }) => ({
        sentenceIndex: index,
        wordIndex: null,
        reason: 'word_timestamps_missing',
        text,
      })),
      sentenceCount: 3,
      wordCount: 0,
      gapCount: 3,
      repeatedLinesPreserved: true,
    },
  })
  const saved = draftOf(studioDetailOf(await oneClickStudioDraft(ctx, group, book.id, draft.id)), draft.id)
  assert.deepEqual(
    saved.scenes.map((s) => s.motion),
    ['type-reveal', 'branch-map', 'book-close'],
  )
  const layout = saved.layouts[0]!
  await writeFile(new URL('style.jpg', dir), (await fetchBytes(layout.previewUrl!)).bytes)
  await writeFile(new URL('style.mp4', dir), (await fetchBytes(saved.exports[0]!.playbackUrl!)).bytes)
  checkPage(pixels('style.mp4', 149), 4)
  for (const frame of [pixels('style.jpg'), pixels('style.mp4', 150), pixels('style.mp4', layout.frame)]) {
    for (const n of [1, 4]) assert.ok(markerPixels(frame, n) < 20)
  }
  checkPage(pixels('style.mp4', 300), 1)
})

async function verifyFrames(saved: ReturnType<typeof draftOf>) {
  assert.deepEqual(
    saved.scenes.map((s) => [s.motion, s.page]),
    [
      ['type-reveal', 4],
      ['book-close', 4],
    ],
  )
  assert.equal(saved.layouts.length, 3)
  await writeFile(new URL('standard.mp4', dir), (await fetchBytes(saved.exports[0]!.playbackUrl!)).bytes)
  for (const layout of saved.layouts) {
    const name = 'preview-' + layout.option + '.jpg'
    await writeFile(new URL(name, dir), (await fetchBytes(layout.previewUrl!)).bytes)
    checkPage(pixels(name), 1)
  }
  const frame = saved.layouts[0]!.frame
  const film = pixels('standard.mp4', frame)
  checkPage(film, 1)
  const preview = pixels('preview-0.jpg')
  const error = film.reduce((sum, v, i) => sum + Math.abs(v - preview[i]!), 0) / film.length
  assert.ok(error < 4, String(error))
  const cut = saved.scenes[1]!.from
  checkPage(pixels('standard.mp4', cut - 1), 4)
  checkPage(pixels('standard.mp4', cut), 1)
  return { cut, frame, error }
}
