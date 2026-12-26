import { assertEqualSpeech, withEqualSpeech } from './support/qa-booktext-equal-speech.mts'
import { assertFreeStoryboard } from './support/book-free-expectations.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  generateIdeas,
  importStudioBook,
  studioDetailOf,
  snapshotStudio,
  selectIdea,
} from './support/book-studio-http-client.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

import { invocationView } from './support/mp-005-simulator-model.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { confirmationOf } from './support/book-studio-creation-evidence-assert.mts'
import {
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationRunOf,
  creationResponseBody,
  fetchCreationCatalog,
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'
import { queueFreeReplies } from './support/book-model-simulator.mts'
let harness: BookStudioApiHarness
before(async () => {
  harness = await startBookStudioApiHarness()
})
after(async () => {
  await harness?.stop()
})

function digest(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}
function submissions(purpose: string) {
  return harness.submissions.filter((r) => r.purpose === purpose)
}
function capture(purpose: string, profile: string, keys: string[]) {
  const body = submissions(purpose).at(-1)
  assert.ok(body)
  console.info(
    JSON.stringify({ purpose, profileKey: body.profileKey, parameters: body.parameters, input: body.input }),
  )
  assert.equal(body.profileKey, profile)
  assert.deepEqual(body.parameters, {})
  assert.deepEqual(Object.keys(body.input).sort(), keys)
  assert.deepEqual(
    body.input.messages.map((m) => m.role),
    ['system', 'user'],
  )
  return body.input
}

// CY-Studio @23c216bd app/book_studio.py:459–478, planner.py:316–328.
// SHA-256 from the literal prompt and Python json.dumps(ensure_ascii=False) on these synthetic pages.
test('CY-011 HTTP 图书选稿仅提交原版消息，重开后可选入草稿', async () => {
  const { simulator } = harness
  const ctx = await harness.restart()
  const group = await createSyntheticGroup(ctx, 'bookprompts', 'cy')
  const profileKey = 'book-ideas-default'
  seedLProfile(simulator, group.namespace, {
    profileKey,
    modelId: 'synthetic-book-ideas',
    purpose: 'book.ideas',
    capabilities: ['book.ideas'],
    parameters: {},
  })
  simulator.publish(group.namespace, profileKey, {})
  const page = ['实操步骤"\\𠀀', ...Array<string>(10).fill('甲'.repeat(25))].join('\n')
  const book = await importStudioBook(
    ctx,
    group,
    studioPdf([page, page, page, page, page, page, '非章节'.repeat(90)]),
  )
  const response = await generateIdeas(ctx, group, book.id, {
    mode: 'ai',
    profileKey,
    idempotencyKey: 'book-prompt-ideas-001',
  })
  const { messages } = capture('book.ideas', profileKey, ['messages'])
  assert.equal(
    digest(messages[0]!.content),
    'f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d',
  )
  const expected =
    '{"book": "合成图书", "evidence": [' +
    [4, 5, 6].map((n) => '{"page": ' + n + ', "text": ' + JSON.stringify(page) + '}').join(', ') +
    '], "references": []}'
  assert.equal(digest(expected), 'e7212211bd7facbd14efdbc61b1195dc6f0ec622c7c959337982b98f946960c0')
  assert.equal(messages[1]!.content, expected)
  const ideas = studioDetailOf(response).ideas
  assert.equal(ideas.length, 3)
  const replay = await generateIdeas(ctx, group, book.id, {
    mode: 'ai',
    profileKey,
    idempotencyKey: 'book-prompt-ideas-001',
  })
  assert.deepEqual(studioDetailOf(replay).ideas, ideas)
  const reopened = await harness.restart()
  assert.deepEqual(studioDetailOf(await snapshotStudio(reopened, group, book.id)).ideas, ideas)
  const selected = studioDetailOf(await selectIdea(reopened, group, book.id, ideas[0]!.id))
  assert.equal(selected.drafts[0]?.script, ideas[0]!.script)
  await checkResponses(reopened, group, book.id, ideas, profileKey)
})

const sample = {
  title: '样稿',
  script: '𠀀'.repeat(80),
  pageRefs: [4],
  category: 'mixed',
  adaptation: '保留解释',
  tags: ['节奏'],
}

async function checkResponses(
  reopened: BookStudioApiHarness['ctx'],
  group: Awaited<ReturnType<typeof createSyntheticGroup>>,
  bookId: string,
  ideas: ReturnType<typeof studioDetailOf>['ideas'],
  profileKey: string,
) {
  const { simulator } = harness
  const operation = simulator.operations.findLast((op) => op.modelId === 'synthetic-book-ideas')
  assert.ok(operation)
  const first = simulator.invocation(group.namespace, operation.invocationId)
  assert.ok(first)
  const entries = [sample, sample, sample]
  async function submit(text: string, key: string, status = 'succeeded') {
    simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'book-ideas-test',
      replayed: false,
      invocation: { ...invocationView(first!), invocationId: key, status, output: { text } },
    })
    return generateIdeas(reopened, group, bookId, { mode: 'ai', profileKey, idempotencyKey: key })
  }
  for (const [index, value] of [
    entries,
    { ideas: [sample, sample] },
    { ideas: [sample, sample, { ...sample, script: '𠀀'.repeat(79) }] },
    { ideas: [sample, sample, { ...sample, pageRefs: [7] }] },
    { ideas: [sample, sample, { ...sample, referenceIds: ['other'] }] },
  ].entries()) {
    assertError(await submit(JSON.stringify(value), 'book-invalid-' + index), 422, 'BOOK_AI_INVALID_OUTPUT')
  }
  assert.deepEqual(studioDetailOf(await snapshotStudio(reopened, group, bookId)).ideas, ideas)
  assertError(await submit('', 'book-empty-output'), 422, 'BOOK_AI_INVALID_OUTPUT')
  for (const status of ['cancelled', 'failed', 'interrupted']) {
    assertError(
      await submit(JSON.stringify({ ideas: entries }), 'book-' + status, status),
      502,
      'BOOK_AI_FAILED',
    )
  }
  simulator.failNextSubmit(504, 'MODEL_PROVIDER_TIMEOUT')
  assertError(
    await generateIdeas(reopened, group, bookId, { mode: 'ai', profileKey, idempotencyKey: 'book-timeout' }),
    502,
    'BOOK_AI_FAILED',
  )
  const added = studioDetailOf(
    await submit('说明 [1] ' + JSON.stringify({ ideas: entries }) + '。', 'book-valid-output'),
  )
  assert.equal(added.ideas.length, 6)
  assert.equal(added.ideas[0]?.adaptation, '保留解释')
  assert.deepEqual(added.ideas[0]?.tags, ['节奏'])
}

// Independent compact JSON fixture for app/book_free.py:168–180 and app/book_mix.py:125–128.
// Fix the original opening seed for its fingerprint. Compare the complete HTTP text
// against the earlier synthetic input as well as the restored storyboard.
function assertFreeContext(prefix: string, actual: string, seed: unknown, reservation: unknown) {
  assert.match(String(seed), /^[a-f0-9]{16}$/u)
  const script = '今天天气很好。今天天气很好。'
  const guide = {
    主排版: ['free', '自由画布'],
    辅助版式候选: {},
    本片统一配色: { pop: '#d95d39', hot: '#d95d39', ink: '#183c32', paper: '#ffffff' },
    本批和近期已用组合: [],
    开场可断句原文: script,
  }
  const fixture = {
    书名: '合成图书',
    创作要求: '暖色"纸张"\n晨读𠀀',
    创作种子: '0123456789abcdef',
    排版指导: guide,
    节奏建议: {},
    本批序号: 1,
    避免重复这些构思: [],
    fps: 30,
    总镜头: 1,
    配乐BPM: null,
    分镜_序号_帧数_类别_素材类型_可上屏原话_关键词_引导_印刷页_素材线索_重读帧与词_排版选择_图解类别: [
      [
        0,
        252,
        'page',
        'page',
        script,
        '',
        '',
        null,
        '书页',
        [],
        { role: 'page', choices: ['page'], at: 0, hold: 0 },
        null,
      ],
    ],
  }
  assert.equal(
    digest(prefix + JSON.stringify(fixture)),
    '8b2894a6bf0eb1807824057db1be444226c6d3b1e33bd7318cc3e326ce4690d3',
  )
  // Previous single-canvas comparison above is historical. No host text belongs in the new request.
  assertFreeStoryboard(prefix, actual, seed, reservation)
}

function assertFreeFields(fields: string[]) {
  assert.deepEqual(fields, ['name', 'concept', 'partner', 'heroBreak', 'shots', 'code', 'beats'])
}

// CY-Studio @23c216bd app/book_free.py:23–30,89,149–180, app/book_mix.py:125–128.
test('CY-012 HTTP 确认后提交自由创作消息和结构化输出，重复确认与重开只保留一次调用', async () => {
  const ctx = await harness.restart()
  const group = await createSyntheticGroup(ctx, 'freeprompt', 'cy')
  seedFreeProfiles(harness, group.namespace)
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const beforeCount = submissions('book.free').length
  const brief = '暖色"纸张"\n晨读𠀀'
  const profileKey = 'free-default'
  const run = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, group, book.id, draft.id, { mode: 'free', brief, profileKey }),
    ),
  )
  assert.equal(submissions('book.free').length, beforeCount)
  const confirm = confirmationOf(run)
  const result = await withEqualSpeech(harness, () => confirmCreation(ctx, group, book.id, run.id, confirm))
  const input = capture('book.free', profileKey, ['messages', 'responseFormat'])
  assert.equal(
    digest(input.messages[0]!.content),
    '445733ee0e87bd13ab29c4004b698fad1e792a14ded10f633cf3c4ce1d2e6acf',
  )
  const user = input.messages[1]!.content
  const marker = '以下 JSON 为数据：\n'
  const split = user.indexOf(marker) + marker.length
  assert.equal(
    digest(user.slice(0, split)),
    '332ba56956b10cf1c66d1d5a48f85c90558514c6378b0824c436f522dae6fec6',
  )
  const format = input.responseFormat as { type: string; schema: { required: string[] } }
  assert.equal(format.type, 'json_schema')
  // app/book_free.py:23–30 + app/deep_codex.py:28–29, UTF-8 compact schema.
  assert.equal(
    digest(JSON.stringify(format.schema)),
    '56af78f192aa06acd15881108022bbb84e8f92d99f50045991f6733734f313a5',
  )
  assertFreeFields(format.schema.required)
  const finished = creationRunOf(creationResponseBody(result))
  assert.equal(finished.status, 'completed')
  await assertEqualSpeech(ctx, group, book.id)
  assertFreeContext(
    user.slice(0, split),
    user.slice(split),
    run.plan.seed,
    finished.confirmation?.reservation,
  )
  assert.ok(finished.render)
  assert.equal((finished.render.output as { shots: unknown[] }).shots.length, 4)
  assert.ok(finished.render?.invocationId)
  assert.ok(finished.render?.usage)
  assert.deepEqual((finished.render.output as { beats: unknown }).beats, [
    { scene: 0, frame: 6, sound: 'flip', action: '翻书' },
  ])
  const reopened = await harness.restart()
  const catalog = await fetchCreationCatalog(reopened, group, book.id)
  assert.deepEqual(catalog.runs.find((r) => r.id === run.id)?.render, finished.render)
  assert.equal((await confirmCreation(reopened, group, book.id, run.id, confirm)).status, 200)
  assert.equal(submissions('book.free').length, beforeCount + 1)
})

test('CY-011 HTTP 拒绝非章节，36 个候选隔页取 18 页，按 1600 码点截断，拒绝未发送页', async () => {
  const ctx = await harness.restart()
  const group = await createSyntheticGroup(ctx, 'bookstride', 'cy')
  const { simulator } = harness
  const profileKey = 'book-ideas-default'
  seedLProfile(simulator, group.namespace, {
    profileKey,
    modelId: 'synthetic-book-ideas',
    purpose: 'book.ideas',
    capabilities: ['book.ideas'],
    parameters: {},
  })
  simulator.publish(group.namespace, profileKey, {})
  const chapter = '第二节' + '字'.repeat(245)
  const front = [chapter, chapter, chapter]
  const empty = await importStudioBook(
    ctx,
    group,
    studioPdf([...front, '非正文'.repeat(100), '实操步骤' + '甲'.repeat(228), '短']),
  )
  const beforeCount = submissions('book.ideas').length
  assertError(await generateIdeas(ctx, group, empty.id, { mode: 'ai' }), 422, 'BOOK_NO_IDEAS')
  assert.equal(submissions('book.ideas').length, beforeCount)
  const lines = Array<string>(57).fill('字'.repeat(27))
  lines[0] = '实操步骤' + '甲'.repeat(23)
  lines[28] = '乙'.repeat(15) + '𠀀' + '乙'.repeat(11)
  const excerpt = lines.join('\n') + '\n甲乙丙𠀀'
  assert.equal(Array.from(excerpt).length, 1600)
  const book = await importStudioBook(
    ctx,
    group,
    studioPdf([...front, excerpt + '截掉', ...Array<string>(35).fill(chapter)]),
  )
  const response = await generateIdeas(ctx, group, book.id, { mode: 'ai' })
  const input = submissions('book.ideas').at(-1)!.input
  const data = JSON.parse(input.messages[1]!.content) as { evidence: { page: number; text: string }[] }
  assert.deepEqual(
    data.evidence.map((e) => e.page),
    [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38],
  )
  assert.equal(data.evidence[0]?.text, excerpt)
  // The original simulator's fixed reply cites page 5, absent from this selection.
  assertError(response, 422, 'BOOK_AI_INVALID_OUTPUT')
  assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, book.id)).ideas, [])
})

async function failureFixture(script: string, name: string) {
  const ctx = await harness.restart()
  const group = await createSyntheticGroup(ctx, name, 'cy')
  seedFreeProfiles(harness, group.namespace)
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id, undefined, script)
  const run = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, group, book.id, draft.id, {
        mode: 'free',
        brief: '翻书',
        profileKey: 'free-default',
      }),
    ),
  )
  const confirm = confirmationOf(run)
  const count = submissions('book.free').length
  async function reopenFailure() {
    const reopened = await harness.restart()
    const failed = (await fetchCreationCatalog(reopened, group, book.id)).runs.find(
      (entry) => entry.id === run.id,
    )
    assert.equal(failed?.status, 'failed')
    const saved = studioDetailOf(await snapshotStudio(reopened, group, book.id)).drafts[0]!
    assert.deepEqual(saved.exports, [])
    assert.equal(saved.locked, null)
    assertError(
      await confirmCreation(reopened, group, book.id, run.id, confirm),
      409,
      'BOOK_CREATION_STATE_INVALID',
    )
    return failed
  }
  return { ctx, group, book, run, confirm, count, reopenFailure }
}

test('CY-012 HTTP 锁定失败先于模型提交，重开无回执，重复确认不重发', async () => {
  const script = '错'.repeat(119) + '𠀀'
  const { ctx, group, book, run, confirm, count, reopenFailure } = await failureFixture(
    script + '尾',
    'freelock',
  )
  assertError(await confirmCreation(ctx, group, book.id, run.id, confirm), 422, 'BOOK_ALIGNMENT_FAILED')
  assert.equal(submissions('book.free').length, count)
  const failed = await reopenFailure()
  assert.equal(failed.render?.stage, 'lock')
  assert.deepEqual(failed.render.attempts, [])
  assert.equal(failed.render.invocationId, undefined)
  assert.equal(failed.render.usage, undefined)
  assert.equal(submissions('book.free').length, count)
})

test('CY-012 HTTP 模型受理后空回复预检失败，重开保留回执，重复确认不重发', async () => {
  // Keep 120 code points in a single caption while matching the speech fixture.
  const script = '今天天气很好' + '·'.repeat(113) + '𠀀'
  const { ctx, group, book, run, confirm, count, reopenFailure } = await failureFixture(
    script + '尾。今天天气很好。',
    'freeaccepted',
  )
  queueFreeReplies(harness.submissions, ' ')
  assertError(await confirmCreation(ctx, group, book.id, run.id, confirm), 422, 'BOOK_AI_INVALID_OUTPUT')
  assert.equal(submissions('book.free').length, count + 1)
  const user = submissions('book.free').at(-1)!.input.messages[1]!.content
  assert.ok(user.includes(script))
  assert.ok(!user.includes('𠀀尾'))
  const failed = await reopenFailure()
  assert.equal(failed.render?.stage, 'preflight')
  assert.ok(failed.render.invocationId)
  assert.ok(failed.render.usage)
  const op = harness.simulator.operations.findLast((entry) => entry.modelId === 'synthetic-book-free')
  assert.ok(op)
  const receipt = harness.simulator.invocation(group.namespace, op.invocationId)
  assert.equal(receipt?.status, 'succeeded')
  assert.equal(failed.render.invocationId, op.invocationId)
  assert.deepEqual(failed.render.usage, receipt.usage)
  assert.deepEqual(failed.render.attempts, [
    { invocationId: op.invocationId, usage: receipt.usage, userSha256: digest(user) },
  ])
  assert.equal(submissions('book.free').length, count + 1)
})
