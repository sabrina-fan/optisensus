import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { fetchBytes, importStudioBook } from './support/book-studio-http-client.mts'
import { editorStateOf, requestEditor, type EditorStateView } from './support/editor-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import type { CreationBatchItemView } from './support/book-studio-creation-batch-http-types.mts'
import {
  batchCreation,
  batchOf,
  confirmCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationResponseBody,
  getCreationBatch,
  seedFreeProfiles,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'

type EditableSubtitle = { fromFrame: number; toFrame: number; text: string }
type FreeConfirm = {
  runId: string
  body: { confirmationId: string; billingDigest: string; confirmed: true }
}
type FirstEnroll = { projectId: string; handoffId: string }

let harness: BookStudioApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookStudioApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

function cyGroup(label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

function subtitleFieldsOf(state: EditorStateView): EditableSubtitle[] {
  assert.ok(state.active)
  return state.active.snapshot.subtitles.map(({ fromFrame, toFrame, text }) => ({
    fromFrame,
    toFrame,
    text,
  }))
}

function exportOf(
  book: CreationBookDetail,
  draftId: string,
  exportId: string,
): CreationBookDetail['drafts'][number]['exports'][number] {
  const draft = book.drafts.find((entry) => entry.id === draftId)
  assert.ok(draft, `未找到制作任务 ${draftId}`)
  const exported = draft.exports.find((entry) => entry.id === exportId)
  assert.ok(exported, `未找到导出 ${exportId}`)
  return exported
}

async function prepareFreeRun(
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  batchId: string,
): Promise<FreeConfirm> {
  const prepared = await batchCreation(ctx, group, bookId, {
    batchId,
    items: [
      {
        draftId,
        mode: 'free',
        brief: '合成图书字幕同版复用验证',
        profileKey: 'free-default',
      },
    ],
  })
  assert.equal(prepared.status, 200, prepared.text)
  const preparedBody = creationResponseBody(prepared, 200)
  assert.equal(batchOf(preparedBody).status, 'awaiting-confirmation')
  const freeRun = (preparedBody.creations as Record<string, unknown>[])[0]!
  const confirmation = freeRun.confirmation as { id: string; digest: string }
  return {
    runId: String(freeRun.id),
    body: {
      confirmationId: confirmation.id,
      billingDigest: confirmation.digest,
      confirmed: true,
    },
  }
}

async function confirmFirstFreeEnroll(
  group: SyntheticGroup,
  bookId: string,
  batchId: string,
  freeRun: FreeConfirm,
): Promise<{ item: CreationBatchItemView; enroll: FirstEnroll }> {
  const confirmed = await confirmCreation(ctx, group, bookId, freeRun.runId, freeRun.body)
  assert.equal(confirmed.status, 200, confirmed.text)
  assert.equal((creationResponseBody(confirmed, 200).creation as Record<string, unknown>).status, 'completed')
  const response = await getCreationBatch(ctx, group, bookId, batchId)
  assert.equal(response.status, 200, response.text)
  const item = batchOf(creationResponseBody(response, 200)).items[0]!
  assert.equal(item.status, 'completed')
  assert.equal(item.enroll?.status, 'enrolled')
  assert.equal(item.enroll?.reused, false)
  return { item, enroll: { projectId: item.enroll!.projectId!, handoffId: item.enroll!.handoffId! } }
}

async function saveSubtitleEdit(
  group: SyntheticGroup,
  projectId: string,
  subtitles: EditableSubtitle[],
): Promise<EditorStateView> {
  const initial = editorStateOf(await requestEditor(ctx, group, projectId, ''), 200)
  assert.ok(initial.currentRevision !== null)
  const saved = await requestEditor(ctx, group, projectId, '/revisions', {
    method: 'POST',
    body: {
      expectedRevision: initial.currentRevision,
      replacements: [],
      subtitles,
    },
  })
  assert.equal(saved.status, 201, saved.text)
  const edited = editorStateOf(await requestEditor(ctx, group, projectId, ''), 200)
  assert.equal(edited.currentRevision, initial.currentRevision + 1)
  return edited
}

async function assertReuseRetainsEdit(input: {
  group: SyntheticGroup
  bookId: string
  batchId: string
  freeRun: FreeConfirm
  enroll: FirstEnroll
  concurrent: boolean
  edited: EditorStateView
  subtitles: EditableSubtitle[]
}): Promise<void> {
  const { group, bookId, batchId, freeRun, enroll, edited, subtitles } = input
  const before = batchOf(creationResponseBody(await getCreationBatch(ctx, group, bookId, batchId), 200))
  const reconfirm = () => confirmCreation(ctx, group, bookId, freeRun.runId, freeRun.body)
  const reconfirmed = input.concurrent ? await Promise.all([reconfirm(), reconfirm()]) : [await reconfirm()]
  for (const result of reconfirmed) assert.equal(result.status, 200, result.text)
  const response = await getCreationBatch(ctx, group, bookId, batchId)
  assert.equal(response.status, 200, response.text)
  const batch = batchOf(creationResponseBody(response, 200))
  const item = batch.items[0]!
  assert.equal(item.enroll?.status, 'enrolled')
  assert.equal(item.enroll?.reused, true)
  assert.equal(item.enroll?.projectId, enroll.projectId)
  assert.equal(item.enroll?.handoffId, enroll.handoffId)
  assert.equal(batch.version, before.version + 1)
  assert.deepEqual(batch.summary, before.summary)
  assert.deepEqual(item, { ...before.items[0], enroll: item.enroll })
  const retained = editorStateOf(await requestEditor(ctx, group, enroll.projectId, ''), 200)
  assert.equal(retained.currentRevision, edited.currentRevision)
  assert.deepEqual(subtitleFieldsOf(retained), subtitles)
}

test('CY-015 图书成片自动入工程保留导出 SRT 并按源帧时间写入工程字幕', { timeout: 600000 }, async () => {
  const group = await cyGroup('enroll-caption')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const submitted = await batchCreation(ctx, group, book.id, {
    batchId: 'cy015-enroll-caption',
    items: [{ draftId: draft.id, mode: 'smart' }],
  })
  assert.equal(submitted.status, 200, submitted.text)
  const body = creationResponseBody(submitted, 200)
  const batch = batchOf(body)
  const item = batch.items[0]!
  assert.equal(batch.status, 'completed')
  assert.equal(item.status, 'completed')
  assert.equal(item.enroll?.status, 'enrolled')
  assert.ok(item.enroll?.projectId)
  assert.equal(item.enroll?.reused, false)

  const exported = exportOf(body.book as CreationBookDetail, draft.id, item.exportId!)
  assert.equal(exported.fps, 30)
  assert.equal(exported.frames, 252)
  const srt = await fetchBytes(exported.srtUrl!)
  assert.equal(
    srt.bytes.toString('utf8'),
    '1\n00:00:00,000 --> 00:00:06,000\n今天天气很好。\n\n2\n00:00:06,000 --> 00:00:08,400\n今天天气很好。\n',
  )

  const state = editorStateOf(await requestEditor(ctx, group, item.enroll!.projectId!, ''), 200)
  assert.equal(state.active?.snapshot.source.fps, 30)
  assert.equal(state.active?.snapshot.source.frameCount, 252)
  assert.deepEqual(subtitleFieldsOf(state), [
    { fromFrame: 0, toFrame: 180, text: '今天天气很好。' },
    { fromFrame: 180, toFrame: 252, text: '今天天气很好。' },
  ])
})

async function checkEnrollmentReuse(concurrent: boolean): Promise<void> {
  const group = await cyGroup(concurrent ? 'enroll-concurrent' : 'enroll-reuse')
  seedFreeProfiles(harness, group.namespace)
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const batchId = concurrent ? 'cy015-enroll-concurrent' : 'cy015-enroll-reuse'
  const freeRun = await prepareFreeRun(group, book.id, draft.id, batchId)
  const { enroll } = await confirmFirstFreeEnroll(group, book.id, batchId, freeRun)
  const editedSubtitles = [{ fromFrame: 0, toFrame: 90, text: '人工修改字幕' }]
  const edited = await saveSubtitleEdit(group, enroll.projectId, editedSubtitles)
  assert.deepEqual(subtitleFieldsOf(edited), editedSubtitles)
  await assertReuseRetainsEdit({
    group,
    bookId: book.id,
    batchId,
    freeRun,
    enroll,
    concurrent,
    edited,
    subtitles: editedSubtitles,
  })
}

test('CY-015 同版成片重复入工程复用原工程且不覆盖用户字幕编辑', { timeout: 900000 }, () =>
  checkEnrollmentReuse(false),
)

test('CY-015 同版成片并发重复确认只记录一次复用且保留用户字幕编辑', { timeout: 240000 }, () =>
  checkEnrollmentReuse(true),
)
