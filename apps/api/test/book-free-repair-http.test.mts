import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { assertEqualSpeech, withEqualSpeech } from './support/qa-booktext-equal-speech.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { assertNamedStoryboard } from './support/book-free-expectations.mts'
import { createHash } from 'node:crypto'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { confirmationOf } from './support/book-studio-creation-evidence-assert.mts'
import {
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  creationRunOf,
  creationResponseBody,
  fetchCreationCatalog,
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'
import { queueFreeReplies, type BookSubmission } from './support/book-model-simulator.mts'

let harness: BookStudioApiHarness
before(async () => {
  harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' } })
})
after(async () => {
  await harness?.stop()
})
const model = 'synthetic-book-free'
const unit = 'compute_ms'
const brief = '手写批注，辅助摄影取景器'
type Group = Awaited<ReturnType<typeof createSyntheticGroup>>
type Ledger = {
  reservations: { model: string; status: string; settledAmount: number }[]
  ledgerEntries: unknown[]
}

async function budget(group: Group, limit: number) {
  const path = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/usage`
  const cookie = group.account.cookie
  const { client } = harness.ctx
  for (const [name, taskKind, operation] of [
    [model, 'book_free', 'book.free'],
    ['synthetic-transcription-v1', 'speech', 'speech.transcribe'],
  ]) {
    const put = await client.request(path + '/budgets', {
      method: 'PUT',
      cookie,
      body: {
        entitlementId: openingIdFor(group.namespace),
        userId: group.account.userId,
        model: name,
        unit,
        limitAmount: name === model ? limit : 100000,
      },
    })
    assert.equal(put.status, 200, put.text)
    const price = await client.request(path + '/pricing-rules', {
      method: 'POST',
      cookie,
      body: {
        entitlementId: openingIdFor(group.namespace),
        taskKind,
        operation,
        model: name,
        terms: [{ unit, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
      },
    })
    assert.equal(price.status, 201, price.text)
  }
  return async () => {
    const response = await client.request(path + '/summary', { cookie })
    assert.equal(response.status, 200)
    return response.body as Ledger
  }
}

let nextGroup = 0
async function setup(limit: number, strict = false) {
  const { ctx } = harness
  const group = await createSyntheticGroup(ctx, 'freerepair' + ++nextGroup, 'cy')
  seedFreeProfiles(harness, group.namespace)
  if (strict) {
    seedLProfile(harness.simulator, group.namespace, {
      profileKey: 'free-default',
      purpose: 'book.free',
      provider: 'bailian',
      modelId: model,
      parameters: {},
      capabilities: ['book.free', 'text.generate'],
      chatModes: {
        api: 'chat.completions',
        nativeTools: true,
        strictJsonSchema: true,
        jsonSchema: true,
        promptJson: true,
        evidence: '本机模拟',
        limitations: '仅合成',
      },
    })
  }
  const ledger = await budget(group, limit)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const run = creationRunOf(
    creationResponseBody(
      await createCreation(ctx, group, book.id, draft.id, {
        mode: 'free',
        brief,
        profileKey: 'free-default',
      }),
    ),
  )
  const start = harness.submissions.length
  return {
    ledger,
    checkClock: () => assertEqualSpeech(ctx, group, book.id),
    run,
    confirm: () => confirmCreation(ctx, group, book.id, run.id, confirmationOf(run)),
    requests: () => harness.submissions.slice(start).filter((r) => r.purpose === 'book.free'),
    read: async () => (await fetchCreationCatalog(ctx, group, book.id)).runs.find((r) => r.id === run.id)!,
  }
}

// app/book_free.py:216–222,378–402. Deliberately invalid, ending the 20,000th code point with a surrogate pair.
const excerpt = 'x'.repeat(19999) + '𠀀'
const answer = excerpt + '尾'
const suffix =
  '\n上次创作未通过本机检查：未返回一份完整的 name、concept、code、beats JSON。\n请重新返回完整 JSON。上次输出仅作参考：\n' +
  excerpt
function checkRepair(requests: BookSubmission[]) {
  assert.equal(requests.length, 2)
  const [first, repair] = requests as [BookSubmission, BookSubmission]
  assert.notEqual(first.idempotencyKey, repair.idempotencyKey)
  assert.equal(first.profileKey, repair.profileKey)
  assert.deepEqual(first.parameters, repair.parameters)
  const [system, user] = first.input.messages
  assert.deepEqual(repair.input, {
    ...first.input,
    messages: [system, { role: 'user', content: user!.content + suffix }],
  })
  const expected = user!.content + suffix
  console.info('CY-012 repair SHA-256', createHash('sha256').update(expected).digest('hex'))
}

test('CY-012 只修正一次，修正复用首轮分镜，回执分别结算，重复确认不重扣', async () => {
  const env = await setup(200)
  queueFreeReplies(harness.submissions, answer)
  const result = await withEqualSpeech(harness, env.confirm)
  checkRepair(env.requests())
  assert.equal(result.status, 200, result.text)
  const saved = await env.read()
  assert.equal(saved.status, 'completed')
  await env.checkClock()
  assert.equal(saved.render?.repairs, 1)
  assert.match(env.run.billing!.description, /最多再调用一次修正/u)
  const [first, repair] = env.requests()
  const seed = env.run.plan.seed
  assert.equal(typeof seed, 'string')
  assertNamedStoryboard(first!.input.messages[1]!.content, seed, saved.confirmation!.reservation, suffix)
  const digests = (saved.render.attempts as { userSha256: string }[]).map((x) => x.userSha256)
  assert.deepEqual(
    digests,
    [first, repair].map((x) => createHash('sha256').update(x!.input.messages[1]!.content).digest('hex')),
  )
  assert.equal(
    new Set((saved.render.attempts as { invocationId: string }[]).map((x) => x.invocationId)).size,
    2,
  )
  const ledger = await env.ledger()
  assert.deepEqual(
    ledger.reservations.filter((r) => r.model === model).map((r) => [r.status, r.settledAmount]),
    [
      ['settled', 17],
      ['settled', 17],
    ],
  )
  assert.equal((await env.confirm()).status, 200)
  assert.deepEqual((await env.ledger()).ledgerEntries, ledger.ledgerEntries)
  assert.equal(env.requests().length, 2)
})

test('CY-012 余额只够首次预留时修正不出网，失败后重放不扣费', async () => {
  const env = await setup(100)
  queueFreeReplies(harness.submissions, answer)
  assertError(await env.confirm(), 502, 'BOOK_AI_FAILED')
  const saved = await env.read()
  assert.equal(saved.render?.stage, 'repair')
  assert.ok(saved.render.invocationId)
  const ledger = await env.ledger()
  assert.deepEqual(
    ledger.reservations.filter((r) => r.model === model).map((r) => r.settledAmount),
    [17],
  )
  assertError(await env.confirm(), 409, 'BOOK_CREATION_STATE_INVALID')
  assert.deepEqual((await env.ledger()).ledgerEntries, ledger.ledgerEntries)
  assert.equal(env.requests().length, 1)
})

test('CY-012 两次无效后结束，超时不修正', async () => {
  const env = await setup(200)
  queueFreeReplies(harness.submissions, answer, '{}')
  assertError(await env.confirm(), 422, 'BOOK_AI_INVALID_OUTPUT')
  checkRepair(env.requests())
  assert.equal((await env.read()).status, 'failed')
  const ledger = await env.ledger()
  assert.equal(ledger.reservations.filter((r) => r.model === model).length, 2)
  assertError(await env.confirm(), 409, 'BOOK_CREATION_STATE_INVALID')
  assert.deepEqual((await env.ledger()).ledgerEntries, ledger.ledgerEntries)
  assert.equal(env.requests().length, 2)
  const timeout = await setup(200)
  harness.simulator.failNextSubmit(504, 'MODEL_PROVIDER_TIMEOUT')
  assertError(await timeout.confirm(), 502, 'BOOK_AI_FAILED')
  assert.equal(timeout.requests().length, 1)
  assert.equal((await timeout.read()).render?.stage, 'model')
})

test('SH-AI-MODE 图书自由创作保留完整分镜和动作表，首单严格且重放不增单', async () => {
  const env = await setup(200, true)
  const result = await withEqualSpeech(harness, env.confirm)
  assert.equal(result.status, 200, result.text)
  assert.equal((await env.confirm()).status, 200)
  assert.equal(env.requests().length, 1)
  const format = env.requests()[0]!.input.responseFormat
  assert.partialDeepStrictEqual(format, {
    type: 'json_schema',
    name: 'book_free',
    strict: true,
    schema: {
      required: ['name', 'concept', 'partner', 'heroBreak', 'shots', 'code', 'beats'],
      additionalProperties: false,
      properties: {
        shots: { items: { required: ['scene', 'role', 'style', 'caption', 'at', 'hold'] } },
        beats: { items: { required: ['scene', 'frame', 'sound', 'action'] } },
      },
    },
  })
})
