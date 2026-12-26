import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { importStudioBook, snapshotStudio, studioDetailOf } from './support/book-studio-http-client.mts'
import { confirmationOf } from './support/book-studio-creation-evidence-assert.mts'
import { queueFreeReplies } from './support/book-model-simulator.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import {
  batchCreation,
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationResponseBody,
  creationRunOf,
  seedFreeProfiles,
  type CreationRunView,
} from './support/book-studio-creation-http-support.mts'

const free = { mode: 'free', profileKey: 'free-default' }
async function prepare(t: TestContext) {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const g = await createSyntheticGroup(h.ctx, 'timedfree', 'cy')
  seedFreeProfiles(h, g.namespace)
  await createFreePricingRule(h.ctx, g)
  const { id } = await importStudioBook(h.ctx, g, studioPdf())
  const draft = await createDraftWithAudio(h.ctx, g, id)
  return {
    h,
    g,
    id,
    draft,
    confirm: (r: CreationRunView) => confirmCreation(h.ctx, g, id, r.id, confirmationOf(r)),
  }
}

test('CY-012 未确认不转写，转写失败不发送画面创作，重复确认不重试', { timeout: 120000 }, async (t) => {
  const { h, g, id, draft, confirm } = await prepare(t)
  const run = creationRunOf(
    creationResponseBody(await createCreation(h.ctx, g, id, draft.id, { ...free, brief: '晨读' })),
  )
  const speech = () =>
    h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/transcriptions')
  assert.equal(speech().length, 0)
  h.simulator.setSpeechScenario({ submitStatus: 'failed' })
  assertError(await confirm(run), 502, 'BOOK_SPEECH_FAILED')
  assert.equal(speech().length, 1)
  assert.equal(h.submissions.length, 0)
  assertError(await confirm(run), 409, 'BOOK_CREATION_STATE_INVALID')
  assert.equal(speech().length, 1)
  assert.equal(studioDetailOf(await snapshotStudio(h.ctx, g, id)).drafts[0]?.exports.length, 0)
})

test('CY-015 同稿自由两条用锁定时间，历史包含首个可见书页的辅助版式', { timeout: 240000 }, async (t) => {
  const { h, g, id, draft, confirm } = await prepare(t)
  const item = { ...free, draftId: draft.id, brief: '手写批注，辅助摄影取景器' }
  const body = creationResponseBody(
    await batchCreation(h.ctx, g, id, { batchId: 'free-timeline', enroll: false, items: [item, item] }),
  )
  const [first, second] = body.creations as CreationRunView[]
  const saved = creationRunOf(creationResponseBody(await confirm(first!)))
  const reservation = saved.confirmation!.reservation as { pace: number }
  const firstUser = h.submissions[0]!.input.messages[1]!.content
  const data = JSON.parse(firstUser.split('以下 JSON 为数据：\n')[1]!) as Record<string, unknown>
  const rows = data[
    '分镜_序号_帧数_类别_素材类型_可上屏原话_关键词_引导_印刷页_素材线索_重读帧与词_排版选择_图解类别'
  ] as unknown[][]
  // book_story.py:256-276. The speech fixture places the second sentence at 6s, not halfway.
  const lengths = reservation.pace < 0.98 ? [60, 60, 60, 72] : [90, 90, 72]
  assert.deepEqual(
    rows.map((row) => row[1]),
    lengths,
  )
  const locked = studioDetailOf(await snapshotStudio(h.ctx, g, id)).drafts[0]!.locked!
  assert.deepEqual(
    locked.captions.map((c) => [c.from, c.to]),
    [
      [0, 180],
      [180, 252],
    ],
  )
  // The simulator repeats the first artwork on both attempts.
  assertError(await confirm(second!), 409, 'BOOK_CREATION_FINGERPRINT_DUPLICATE')
  const sequence = lengths.length === 3 ? 'page+ page page' : 'page+ page page page'
  const next = h.submissions[1]!.input.messages[1]!.content
  assert.ok(next.includes('"本批和近期已用组合":[["paper","prism","' + sequence + '"]]'))
  assert.ok(next.includes('"本批序号":2,"避免重复这些构思":["合成自由创作"]'))
  assert.equal(
    h.simulator.requests.filter((r) => r.path === '/v1/speech/transcriptions' && r.method === 'POST').length,
    1,
  )
})

test('CY-012 空要求进入真实出站消息，原稿无法对齐时不提交画面或修正', { timeout: 120000 }, async (t) => {
  const { h, g, id, draft, confirm } = await prepare(t)
  const bad = await createDraftWithAudio(h.ctx, g, id, undefined, '错'.repeat(120))
  const mismatch = creationRunOf(creationResponseBody(await createCreation(h.ctx, g, id, bad.id, free)))
  assertError(await confirm(mismatch), 422, 'BOOK_ALIGNMENT_FAILED')
  assert.equal(h.submissions.length, 0)
  const empty = creationRunOf(
    creationResponseBody(await createCreation(h.ctx, g, id, draft.id, { ...free, brief: '' })),
  )
  queueFreeReplies(h.submissions, '{}', '{}')
  assertError(await confirm(empty), 422, 'BOOK_AI_INVALID_OUTPUT')
  assert.equal(h.submissions.length, 2)
  for (const r of h.submissions) assert.ok(r.input.messages[1]!.content.includes('"创作要求":"","创作种子"'))
})
