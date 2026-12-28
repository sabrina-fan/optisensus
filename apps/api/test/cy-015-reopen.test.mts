import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, snapshotStudio } from './support/book-studio-http-client.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  createDraftWithAudio,
  creationBookOf,
  creationResponseBody,
  freshAudioBytes,
  getCreationBatch,
  pairBatch,
  retryCreationBatch,
  type CreationBookDetail,
} from './support/book-studio-creation-http-support.mts'

function outputs(book: CreationBookDetail) {
  return book.drafts
    .flatMap((d) =>
      d.exports.map((e) => ({
        draft: d.id,
        id: e.id,
        sha256: e.sha256,
        film: e.filmVersionId,
        srt: e.srtVersionId,
        zip: e.zipVersionId,
      })),
    )
    .sort((a, b) => a.draft.localeCompare(b.draft))
}

async function pairedItems(ctx: FlowContext, group: SyntheticGroup, id: string) {
  const audios = Array.from({ length: 30 }, (_, i) => ({ id: 'a' + i, name: '书页' + (i + 1) + '.wav' }))
  const scripts = audios.map((a, i) => ({ id: 's' + i, name: a.name.replace('.wav', '.txt') }))
  async function match(count: number) {
    const res = await pairBatch(ctx, group, id, { audios, scripts: scripts.slice(0, count), inserts: [] })
    assert.equal(res.status, 200, res.text)
    const { pairing } = res.body as {
      pairing: { rows: { audioId: string; script: { fileId: string | null } }[] }
    }
    assert.deepEqual(
      pairing.rows.map((row) => [row.audioId, row.script.fileId]),
      audios.map((a, i) => [a.id, i < count ? 's' + i : null]),
    )
  }
  await match(29)
  await match(30)
  const items = []
  for (const [i, a] of audios.entries()) {
    const draft = await createDraftWithAudio(ctx, group, id, {
      bytes: freshAudioBytes(i + 1),
      fileName: a.name,
    })
    items.push({ draftId: draft.id, mode: 'pick', styleIds: ['STY-02'] })
  }
  assert.equal(new Set(items.map((item) => item.draftId)).size, 30)
  return items
}

test(
  'CY-015 同名配对补齐第 30 稿，单条失败后重启只补交该条并保留 29 份成片',
  { timeout: 750000 },
  async (t) => {
    const h = await startBookStudioApiHarness()
    t.after(() => h.stop())
    let ctx = h.ctx
    const group = await createSyntheticGroup(ctx, 'reopen30', 'cy')
    const { id } = await importStudioBook(ctx, group, studioPdf())
    const items = await pairedItems(ctx, group, id)
    const batchId = 'cy015-reopen30'
    const speech = () =>
      h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions').length
    h.platform.failNext('writeComplete')
    const first = batchOf(creationResponseBody(await batchCreation(ctx, group, id, { batchId, items }), 200))
    const failed = first.items.filter((item) => item.status === 'failed')
    assert.equal(failed.length, 1, JSON.stringify(first.summary))
    const index = failed[0]!.index
    const completed = first.items.filter((item) => item.status === 'completed')
    assert.equal(completed.length, 29)
    const original = outputs(creationBookOf(await snapshotStudio(ctx, group, id)))
    assert.equal(original.length, 29)
    const before = speech()
    ctx = await h.restart()
    const read = async () =>
      batchOf(creationResponseBody(await getCreationBatch(ctx, group, id, batchId), 200))
    assert.deepEqual((await read()).items, first.items)
    const retry = async () =>
      batchOf(
        creationResponseBody(
          await retryCreationBatch(ctx, group, id, batchId, { body: { items: [index] } }),
          200,
        ),
      )
    const final = await retry()
    assert.equal(final.summary.completed, 30)
    assert.equal(final.summary.enrolled, 30)
    assert.deepEqual(
      final.items.filter((i) => i.index !== index),
      completed,
    )
    assert.equal(final.items[index - 1]!.attempts, 2)
    const after = outputs(creationBookOf(await snapshotStudio(ctx, group, id)))
    assert.equal(after.length, 30)
    assert.deepEqual(
      after.filter((o) => o.draft !== failed[0]!.draftId),
      original,
    )
    assert.equal(speech(), before)
    assert.deepEqual((await retry()).items, final.items)
    assert.equal(speech(), before)
    t.diagnostic(
      JSON.stringify({
        index,
        before,
        after: speech(),
        unchanged: original.length,
        hashes: after.map((o) => o.sha256),
      }),
    )
  },
)
