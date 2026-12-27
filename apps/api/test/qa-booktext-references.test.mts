import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { assertError } from './support/book-studio-http-assert.mts'
import { test, type TestContext } from 'node:test'
import { emptyStudioState } from '../src/books/studio-constants.ts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  importStudioBook,
  generateIdeas,
  studioDetailOf,
  selectIdea,
  snapshotStudio,
  updateStudioDraft,
} from './support/book-studio-http-client.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'

const { connectBookStore } = (await import(
  new URL('../dist/book-store.js', import.meta.url).href
)) as typeof import('../src/book-store.ts')

// book_studio.py:217–252,456,471,478,487. Persisted records, never request-supplied context.
const references = Array.from({ length: 11 }, (_, i) => ({
  id: (i + 1).toString(16).padStart(16, '0'),
  account: '合成账号',
  caption: '"晨读"\n𠀀' + i,
  video: null,
  ...(i === 10 ? { published: '合成日期', researchSource: 'douyin' } : {}),
  privateField: '不外发',
}))
const expected = references
  .slice(1)
  .map(
    (r, index) =>
      '{"id": "' +
      r.id +
      '", "account": "合成账号", "caption": ' +
      JSON.stringify(r.caption) +
      ', "video": null' +
      (index === 9 ? ', "researchSource": "douyin", "published": "合成日期"' : '') +
      '}',
  )
  .join(', ')

const title = '  ' + '甲'.repeat(121) + '𠀀 '
const item = {
  title,
  category: 'code',
  script: '乙'.repeat(80),
  pageRefs: [4],
  referenceIds: [references[0]!.id],
}
const text = JSON.stringify({ ideas: [item, item, item] })

async function setupBook(t: TestContext, label: string, registered: unknown[]) {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx, simulator, submissions } = h
  const group = await createSyntheticGroup(ctx, label, 'cy')
  const profileKey = 'book-ideas-default'
  seedLProfile(simulator, group.namespace, {
    profileKey,
    modelId: 'synthetic-book-ideas',
    purpose: 'book.ideas',
    parameters: {},
  })
  simulator.publish(group.namespace, profileKey, {})
  const { id } = await importStudioBook(ctx, group, studioPdf())
  const state = { ...emptyStudioState(), references: registered }
  const store = await connectBookStore(h.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!)
  try {
    await store.saveStudio(
      { workspaceId: group.workspaceId, ownerNamespace: group.namespace, workbench: 'cy' },
      id,
      0,
      state,
    )
  } finally {
    await store.disconnect()
  }
  return { h, ctx, group, id, simulator, submissions }
}

test(
  'CY-011 本书已有对标用于基础稿和模型选稿，最后十条按原文字段顺序发送',
  { timeout: 120000 },
  async (t) => {
    const { ctx, group: g, id, simulator, submissions } = await setupBook(t, 'bookrefs', references)
    const basic = studioDetailOf(await generateIdeas(ctx, g, id))
    assert.deepEqual(basic.ideas[0]?.referenceIds, [references[10]!.id])
    studioDetailOf(await generateIdeas(ctx, g, id, { mode: 'ai' }))
    const user = submissions[0]!.input.messages[1]!.content
    assert.equal(user.slice(user.indexOf('"references":')), '"references": [' + expected + ']}')
    const op = simulator.operations.find((o) => o.modelId === 'synthetic-book-ideas')!
    const first = simulator.invocation(g.namespace, op.invocationId)!
    simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'book-ref-test',
      replayed: false,
      invocation: {
        ...invocationView(first),
        invocationId: 'book-ref-test-id',
        status: 'succeeded',
        output: { text },
      },
    })
    const result = studioDetailOf(await generateIdeas(ctx, g, id, { mode: 'ai' }))
    const draft = studioDetailOf(await selectIdea(ctx, g, id, result.ideas[0]!.id)).drafts[0]!
    assert.deepEqual(draft.referenceIds, item.referenceIds)
    assert.equal(draft.title, title)
    const changed = studioDetailOf(
      await updateStudioDraft(ctx, g, id, draft.id, { revision: draft.revision, title: title + '新' }),
    )
    assert.equal(changed.drafts[0]?.title, title + '新')
  },
)

// CY-Studio book_studio.py:416–427, 454–479, 495. Only this book supplies the binding.
test('CY-011 调研稿逐条绑定本轮已核查对标，跨轮或空绑定整批拒绝，重开保留轮次', async (t) => {
  const researchRun = '0123456789abcdef'
  const current = { ...references[10]!, researchRun }
  const { h, ctx, group, id, simulator, submissions } = await setupBook(t, 'bookresearch', [
    current,
    { ...references[0]!, researchRun: '1111111111111111' },
    references[1],
  ])
  const body = { mode: 'ai', researchRun }
  const submit = (payload: Record<string, unknown>) => generateIdeas(ctx, group, id, payload)
  assertError(await submit({ ...body, researchRun: 'ffffffffffffffff' }), 422, 'BOOK_NO_IDEAS')
  assert.equal((await submit({ ...body, mode: 'local' })).status, 400)
  assert.equal((await submit({ ...body, referenceIds: [current.id] })).status, 400)
  assert.equal(submissions.length, 0)
  assertError(await submit(body), 422, 'BOOK_AI_INVALID_OUTPUT')
  const [system, user] = submissions[0]!.input.messages
  assert.equal(
    createHash('sha256').update(system!.content).digest('hex'),
    'f66dd46dbf8bcdbf4f6a8465e7d47d607db8af5a86c0d6d85418165f4df4aa1f',
  )
  const expectedReference =
    '{"id": "' +
    current.id +
    '", "account": "合成账号", "caption": ' +
    JSON.stringify(current.caption) +
    ', "video": null, "researchRun": "' +
    researchRun +
    '", "published": "合成日期", "researchSource": "douyin"}'
  const content = user!.content
  assert.equal(content.slice(content.indexOf('"references":')), '"references": [' + expectedReference + ']}')
  const op = simulator.operations.find((row) => row.modelId === 'synthetic-book-ideas')!
  const first = simulator.invocation(group.namespace, op.invocationId)!
  const bound = { ...item, referenceIds: [current.id] }
  function reply(key: string, referenceIds: string[]) {
    const ideas = [bound, bound, { ...item, referenceIds }]
    simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'book-research',
      replayed: false,
      invocation: {
        ...invocationView(first),
        invocationId: key,
        status: 'succeeded',
        output: { text: JSON.stringify({ ideas }) },
      },
    })
    return submit({ ...body, idempotencyKey: key })
  }
  assertError(await reply('research-empty', []), 422, 'BOOK_AI_INVALID_OUTPUT')
  assertError(await reply('research-other', [current.id, references[0]!.id]), 422, 'BOOK_AI_INVALID_OUTPUT')
  assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, id)).ideas, [])
  const saved = studioDetailOf(await reply('research-ok', [current.id]))
  assert.equal(saved.ideas.length, 3)
  for (const idea of saved.ideas) {
    assert.deepEqual(idea.referenceIds, [current.id])
    assert.ok('researchRun' in idea && idea.researchRun === researchRun)
  }
  const reopened = await h.restart()
  assert.deepEqual(studioDetailOf(await snapshotStudio(reopened, group, id)).ideas, saved.ideas)
})
