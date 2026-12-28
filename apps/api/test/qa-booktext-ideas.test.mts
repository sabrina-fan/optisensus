import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  importStudioBook,
  generateIdeas,
  studioDetailOf,
  snapshotStudio,
  selectIdea,
} from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

// CY-Studio 23c216bd book_studio.py:459–478. Python UTF-8 json.dumps with default spacing.
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const page =
  '实操步骤"\\' + '甲'.repeat(19) + ('\n' + '乙'.repeat(26)).repeat(7) + '\n' + '丙'.repeat(25) + '𠀀'

test(
  'CY-010/011 封面和空白页不作证据，240 码点不提交，241 码点逐字送出并绑定草稿',
  { timeout: 120000 },
  async (t) => {
    const harness = await startBookStudioApiHarness()
    t.after(() => harness.stop())
    const { ctx, simulator, submissions } = harness
    const group = await createSyntheticGroup(ctx, 'booktextideas', 'cy')
    const profileKey = 'book-ideas-default'
    seedLProfile(simulator, group.namespace, {
      profileKey,
      modelId: 'synthetic-book-ideas',
      purpose: 'book.ideas',
      parameters: {},
    })
    simulator.publish(group.namespace, profileKey, {})
    const front = [page, '', '']
    const short = page.replace('丙', '')
    assert.equal(Array.from(short).length, 240)
    const empty = await importStudioBook(ctx, group, studioPdf([...front, '', short, '']))
    for (const mode of ['local', 'ai']) {
      assertError(await generateIdeas(ctx, group, empty.id, { mode }), 422, 'BOOK_NO_IDEAS')
    }
    assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, empty.id)).ideas, [])
    assert.equal(submissions.length, 0)
    const book = await importStudioBook(ctx, group, studioPdf([...front, page, page, page, short]))
    const basic = studioDetailOf(await generateIdeas(ctx, group, book.id))
    assert.deepEqual(
      basic.ideas.map((idea) => idea.pageRefs),
      [[4], [5], [6]],
    )
    assert.equal(submissions.length, 0)
    const result = studioDetailOf(await generateIdeas(ctx, group, book.id, { mode: 'ai' }))
    assert.equal(submissions.length, 1)
    const [request] = submissions
    assert.ok(request)
    assert.equal(request.purpose, 'book.ideas')
    assert.equal(request.profileKey, profileKey)
    assert.deepEqual(request.parameters, {})
    const evidence = [4, 5, 6].map((n) => '{"page": ' + n + ', "text": ' + JSON.stringify(page) + '}')
    const content = '{"book": "合成图书", "evidence": [' + evidence.join(', ') + '], "references": []}'
    assert.equal(hash(content), 'a389096a40d7ced17b6b5cc8aec2ad7921fdbdc21ecfbe1556685aea05e57d2d')
    const system = request.input.messages[0]!.content
    assert.equal(hash(system), 'f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d')
    assert.deepEqual(request.input, {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    })
    assert.equal(result.ideas.length, 6)
    assert.deepEqual(result.ideas.slice(3), basic.ideas)
    const chosen = result.ideas[0]!
    await selectIdea(ctx, group, book.id, chosen.id)
    const saved = studioDetailOf(await snapshotStudio(ctx, group, book.id))
    assert.equal(saved.drafts[0]?.script, chosen.script)
    assert.deepEqual(saved.drafts[0]?.pageRefs, [4])
    assert.equal(submissions.length, 1)
  },
)

function seedIdeaProfiles(
  simulator: BookStudioApiHarness['simulator'],
  namespace: string,
  profileKey: string,
  other: string,
) {
  for (const key of [profileKey, other]) {
    seedLProfile(simulator, namespace, {
      profileKey: key,
      modelId: 'synthetic-book-ideas',
      purpose: 'book.ideas',
      parameters:
        key === other
          ? {}
          : {
              reasoning_effort: { type: 'enum', enum: ['low', 'xhigh'] },
              temperature: { type: 'number', min: 0, max: 2 },
            },
    })
    simulator.publish(namespace, key, {})
  }
}

async function ideaSelectionFixture(t: TestContext) {
  const h = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' } })
  t.after(() => h.stop())
  const { ctx, simulator, submissions } = h
  const group = await createSyntheticGroup(ctx, 'ideas-selection', 'cy')
  const { id } = await importStudioBook(ctx, group, studioPdf())
  const profileKey = 'ideas-selected'
  const other = 'book-ideas-default'
  seedIdeaProfiles(simulator, group.namespace, profileKey, other)
  const root = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy`
  const defaults = { reasoning_effort: 'xhigh', temperature: 0 }
  const select = async (defaultParameters: Record<string, unknown>, key = profileKey) => {
    const saved = await ctx.client.request(root + '/models/selections/book.ideas', {
      method: 'PUT',
      cookie: group.account.cookie,
      body: { profileKey: key, defaultParameters },
    })
    assert.equal(saved.status, 200, saved.text)
  }
  const { cookie, userId } = group.account
  const model = 'synthetic-book-ideas'
  const unit = 'total_tokens'
  const price = await ctx.client.request(root + '/usage/pricing-rules', {
    method: 'POST',
    cookie,
    body: {
      entitlementId: openingIdFor(group.namespace),
      taskKind: 'model_invocation',
      operation: 'book.ideas',
      model,
      terms: [{ unit, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
    },
  })
  assert.equal(price.status, 201, price.text)
  await select(defaults)
  const post = (body: Record<string, unknown>) => generateIdeas(ctx, group, id, body)
  const send = (idempotencyKey: string, key?: string) =>
    post({ mode: 'ai', idempotencyKey, ...(key && { profileKey: key }) })
  const usage = async () => {
    const response = await ctx.client.request(root + '/usage/summary', { cookie })
    assert.equal(response.status, 200, response.text)
    const view = response.body as { reservations: unknown[]; ledgerEntries: unknown[] }
    assert.equal(view.reservations.length, 1)
    return view.ledgerEntries
  }
  async function fund() {
    const funded = await ctx.client.request(root + '/usage/budgets', {
      method: 'PUT',
      cookie,
      body: { entitlementId: openingIdFor(group.namespace), userId, model, unit, limitAmount: 10000 },
    })
    assert.equal(funded.status, 200, funded.text)
  }
  return { group, simulator, submissions, profileKey, other, defaults, select, send, post, usage, fund }
}

test('CY-011 AI 选题采用本台用途默认值，单次指定其他档案不带入这些参数', async (t) => {
  const { group, simulator, submissions, profileKey, other, defaults, select, send, usage, fund } =
    await ideaSelectionFixture(t)
  assertError(await send('no-budget'), 409, 'BUDGET_ACCOUNT_MISSING')
  await fund()
  simulator.setAuthorization(group.namespace, profileKey, 'revoked', null)
  assertError(await send('revoked'), 403, 'MODEL_AUTHORIZATION_REVOKED')
  simulator.setAuthorization(group.namespace, profileKey, 'active', null)
  simulator.setProfileEnabled(group.namespace, profileKey, false)
  assertError(await send('disabled'), 403, 'MODEL_PROFILE_DISABLED')
  simulator.setProfileEnabled(group.namespace, profileKey, true)
  assert.equal(submissions.length, 0)
  studioDetailOf(await send('selected'))
  assert.equal(submissions[0]?.profileKey, profileKey)
  assert.deepEqual(submissions[0]?.parameters, defaults)
  const entries = await usage()
  assert.ok(entries.length > 0)
  await select({ reasoning_effort: 'low' })
  assertError(await send('selected'), 409, 'LEDGER_IDEMPOTENCY_CONFLICT')
  await select({}, other)
  assertError(await send('selected'), 409, 'LEDGER_IDEMPOTENCY_CONFLICT')
  assert.equal(submissions.length, 1)
  assert.equal(simulator.operations.length, 1)
  assert.deepEqual(await usage(), entries)
  await select(defaults)
  studioDetailOf(await send('same-profile', profileKey))
  assert.deepEqual(submissions[1]?.parameters, defaults)
  studioDetailOf(await send('override', other))
  assert.equal(submissions[2]?.profileKey, other)
  assert.deepEqual(submissions[2]?.parameters, {})
})

test('SH-004/CY-011 兜底标志只接受 AI 旧默认，等价省略档案，同键重放不新增用量', async (t) => {
  const { group, simulator, submissions, profileKey, other, defaults, select, send, post, usage, fund } =
    await ideaSelectionFixture(t)
  await fund()
  const request = { mode: 'ai', profileKey: other, profileFallback: true, idempotencyKey: 'first-config' }
  for (const body of [
    ...[false, 0, 1, 'true', null, {}, []].map((profileFallback) => ({ ...request, profileFallback })),
    { mode: 'ai', profileFallback: true },
    { ...request, mode: 'local' },
    { ...request, profileKey },
    { ...request, parameters: defaults },
  ]) {
    assertError(await post(body), 400, 'INVALID_BOOK_INPUT')
  }
  simulator.setAuthorization(group.namespace, profileKey, 'revoked', null)
  assertError(await post(request), 403, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(submissions.length, 0)
  assert.equal(simulator.operations.length, 0)
  simulator.setAuthorization(group.namespace, profileKey, 'active', null)
  const original = studioDetailOf(await post(request))
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0]?.profileKey, profileKey)
  assert.deepEqual(submissions[0]?.parameters, defaults)
  const entries = await usage()
  assert.ok(entries.length > 0)
  const replay = studioDetailOf(await send(request.idempotencyKey))
  assert.deepEqual(replay.ideas, original.ideas)
  // 同键回放会再次请求网关，但只受理一次。换档冲突在业务端拒绝。
  assert.equal(submissions.length, 2)
  // 每次 HTTP 请求有独立追踪号，业务上下文和提交内容必须保持一致。
  type Wire = (typeof submissions)[number] & { context: { traceId: string } }
  const first = submissions[0] as Wire
  const second = submissions[1] as Wire
  assert.notEqual(second.context.traceId, first.context.traceId)
  assert.deepEqual(second, { ...first, context: { ...first.context, traceId: second.context.traceId } })
  assert.equal(simulator.operations.length, 1)
  assert.deepEqual(await usage(), entries)
  await select({}, other)
  assertError(await post(request), 409, 'LEDGER_IDEMPOTENCY_CONFLICT')
  assert.equal(simulator.operations.length, 1)
  assert.equal(submissions.length, 2)
  assert.deepEqual(await usage(), entries)
})
