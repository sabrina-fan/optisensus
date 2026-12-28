import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { assertError } from './support/book-studio-http-assert.mts'
import { test, type TestContext } from 'node:test'
import { emptyStudioState } from '../src/books/studio-constants.ts'
import type { StudioReference } from '../src/books/studio-types.ts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  importStudioBook,
  generateIdeas,
  studioDetailOf,
  selectIdea,
  requestStudio,
  snapshotStudio,
  updateStudioDraft,
} from './support/book-studio-http-client.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import * as permissions from './support/permissions-http-flow.mts'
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

async function setupBook(t: TestContext, label: string, registered: StudioReference[]) {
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
    const registered = rows(await snapshotStudio(ctx, g, id))
    assert.equal(registered.length, references.length)
    assert.ok(registered.every((row) => !('privateField' in row) && !('researchRun' in row)))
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

function assertResearchPrompt(
  messages: { content: string }[],
  current: { id: string; caption: string; researchRun: string },
) {
  const { researchRun } = current
  const [system, user] = messages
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
}

// CY-Studio book_studio.py:416–427, 454–479, 495. Only this book supplies the binding.
test('CY-011 调研稿逐条绑定本轮已核查对标，跨轮或空绑定整批拒绝，重开保留轮次', async (t) => {
  const researchRun = '0123456789abcdef'
  const current = { ...references[10]!, researchRun }
  const { h, ctx, group, id, simulator, submissions } = await setupBook(t, 'bookresearch', [
    current,
    { ...references[0]!, researchRun: '1111111111111111' },
    references[1]!,
  ])
  const body = { mode: 'ai', researchRun }
  const submit = (payload: Record<string, unknown>) => generateIdeas(ctx, group, id, payload)
  assertError(await submit({ ...body, researchRun: 'ffffffffffffffff' }), 422, 'BOOK_NO_IDEAS')
  assert.equal((await submit({ ...body, mode: 'local' })).status, 400)
  assert.equal((await submit({ ...body, referenceIds: [current.id] })).status, 400)
  assert.equal(submissions.length, 0)
  assertError(await submit(body), 422, 'BOOK_AI_INVALID_OUTPUT')
  assertResearchPrompt(submissions[0]!.input.messages, current)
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
  const selected = studioDetailOf(await selectIdea(ctx, group, id, saved.ideas[0]!.id))
  const draft = selected.drafts.find((entry) => entry.ideaId === saved.ideas[0]!.id)
  assert.ok(draft)
  assert.equal(draft.researchRun, researchRun)
  const edited = studioDetailOf(
    await updateStudioDraft(ctx, group, id, draft.id, {
      revision: draft.revision,
      title: draft.title + '（校订）',
    }),
  )
  assert.equal(edited.drafts.find((entry) => entry.id === draft.id)?.researchRun, researchRun)
  const reopened = await h.restart()
  const persisted = studioDetailOf(await snapshotStudio(reopened, group, id))
  assert.deepEqual(persisted.ideas, saved.ideas)
  assert.equal(persisted.drafts.find((entry) => entry.id === draft.id)?.researchRun, researchRun)
})

// CY-Studio book_daily.py:25–30 and book_studio.py:217–252,456–490.
function rows(response: Awaited<ReturnType<typeof requestStudio>>) {
  const detail = studioDetailOf(response)
  assert.ok('references' in detail && Array.isArray(detail.references))
  return detail.references as Record<string, unknown>[]
}

test('CY-011 手动登记按账号和文案去重，重启后基础稿与 AI 使用本书的最新参考', async (t) => {
  const { ctx, group, id, h, submissions } = await setupBook(t, 'manualrefs', [])
  const register = (body: object) =>
    requestStudio(ctx, group, id, { method: 'POST', suffix: '/references', body })
  const first = { account: ' 合成甲 ', caption: ' 标题\n“原文”𠀀 ', likes: 3, note: '初稿' }
  const [saved] = rows(await register(first))
  assert.ok(saved && typeof saved.id === 'string')
  assert.match(saved.id, /^[0-9a-f]{16}$/u)
  assert.equal(saved.account, '合成甲')
  assert.equal(saved.caption, '标题\n“原文”𠀀')
  assert.equal(saved.source, '手动登记 · 待核实')
  assert.equal(saved.sales, '未核实')
  assert.equal(saved.category, 'mixed')
  assert.equal(saved.likes, '3')
  assert.equal(saved.video, null)
  const caption = '𠀀'.repeat(2001)
  const expanded = rows(await register({ account: '甲'.repeat(121), caption }))
  assert.equal(expanded[1]?.caption, '𠀀'.repeat(2000))
  assert.equal(expanded[1]?.account, '甲'.repeat(120))
  const updated = rows(await register({ ...first, account: '合成甲', note: '新备注', category: 'pages' }))
  assert.equal(updated.length, 2)
  assert.equal(updated[1]?.id, saved.id)
  assert.equal(updated[1]?.note, '新备注')
  assert.equal(updated[1]?.category, 'pages')
  assert.equal(submissions.length, 0)
  const basic = studioDetailOf(await generateIdeas(ctx, group, id))
  assert.deepEqual(basic.ideas[0]?.referenceIds, [saved.id])
  studioDetailOf(await generateIdeas(ctx, group, id, { mode: 'ai' }))
  const sent = JSON.parse(submissions[0]!.input.messages[1]!.content) as { references: unknown[] }
  assert.deepEqual(sent.references, updated)
  const reopened = await h.restart()
  assert.deepEqual(rows(await snapshotStudio(reopened, group, id)), updated)
})

test('CY-011 手动参考校验写权限和输入，拒绝冒充平台核查及跨书引用', async (t) => {
  const { ctx, group, id, submissions } = await setupBook(t, 'manualdeny', [])
  const email = 'manual-refs@example.test'
  const viewer = await permissions.createActiveAccount(ctx, email, '图书只读成员')
  await permissions.acceptInvitation(
    ctx,
    viewer.cookie,
    await permissions.inviteMember(ctx, group.account.cookie, group.workspaceId, email, 'viewer'),
  )
  const original = { account: '合成甲', caption: '未验证的标题' }
  const register = (body: object, cookie = group.account.cookie) =>
    requestStudio(ctx, group, id, { method: 'POST', suffix: '/references', body, cookie })
  assert.equal((await register(original, viewer.cookie)).status, 403)
  for (const extra of [
    { account: '' },
    { caption: '  ' },
    { category: 'unknown' },
    { id: '0123456789abcdef' },
    { verified: true },
    { researchRun: '0123456789abcdef' },
    { source: '平台核查' },
    { referenceVideo: '/private/file' },
    { video: 'other-book' },
    { note: 'a\0b' },
    { caption: '\ud800' },
  ]) {
    assertError(await register({ ...original, ...extra }), 400, 'INVALID_BOOK_INPUT')
  }
  assert.deepEqual(rows(await snapshotStudio(ctx, group, id)), [])
  rows(await register(original))
  const other = await createSyntheticGroup(ctx, 'manualforeign', 'cy')
  const foreign = await requestStudio(ctx, other, id, {
    method: 'POST',
    suffix: '/references',
    body: original,
  })
  assert.equal(foreign.status, 404)
  assert.equal(rows(await snapshotStudio(ctx, group, id)).length, 1)
  assert.equal(submissions.length, 0)
})

test('CY-011 同书并发登记和选稿各自保存，重复登记只占一条，另一本书不可见', async (t) => {
  const { ctx, group, id } = await setupBook(t, 'concurrentrefs', [])
  const other = await importStudioBook(ctx, group, studioPdf(['另一本合成图书，仅供隔离验证。']), 'other.pdf')
  const first = studioDetailOf(await generateIdeas(ctx, group, id))
  const [idea] = first.ideas
  assert.ok(idea)
  const register = (account: string) =>
    requestStudio(ctx, group, id, {
      method: 'POST',
      suffix: '/references',
      body: { account, caption: '并发登记' },
    })
  const select = () => selectIdea(ctx, group, id, idea.id)
  const [a, b, c, d, e, f] = await Promise.all([
    register('合成甲'),
    select(),
    register('合成乙'),
    select(),
    register('合成甲'),
    generateIdeas(ctx, group, id),
  ])
  for (const response of [a, c, e]) rows(response)
  const selected = [b, d].map((response) => {
    const detail = studioDetailOf(response)
    assert.ok(detail.activeDraft)
    assert.equal(detail.activeDraft, detail.drafts[0]?.id)
    return detail.activeDraft
  })
  assert.notEqual(selected[0], selected[1])
  const fresh = await snapshotStudio(ctx, group, id)
  const detail = studioDetailOf(fresh)
  assert.deepEqual(detail.drafts.map((draft) => draft.id).sort(), selected.sort())
  assert.equal(detail.activeDraft, detail.drafts[0]?.id)
  assert.deepEqual(detail.ideas, studioDetailOf(f).ideas)
  assert.ok(detail.ideas.length > first.ideas.length)
  const accounts = rows(fresh).map((row) => row.account)
  assert.equal(accounts.length, 2)
  assert.deepEqual(new Set(accounts), new Set(['合成甲', '合成乙']))
  assert.deepEqual(rows(await snapshotStudio(ctx, group, other.id)), [])
})

test('CY-011 模型停用、撤权与过期分别提示，系统认证和供应商拒绝不误报撤权', async (t) => {
  const { ctx, group, id, simulator } = await setupBook(t, 'bookauth', [])
  const profile = 'book-ideas-default'
  const ns = group.namespace
  const submit = () => generateIdeas(ctx, group, id, { mode: 'ai' })
  async function denied(code: string, message: string, status = 403) {
    const response = await submit()
    assertError(response, status, code)
    assert.deepEqual(response.body, { code, message })
  }
  simulator.setAuthorization(ns, profile, 'revoked', null)
  await denied('MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销')
  simulator.setAuthorization(ns, profile, 'active', '2020-01-01T00:00:00.000Z')
  await denied('MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期')
  simulator.setAuthorization(ns, profile, 'active', null)
  simulator.setProfileEnabled(ns, profile, false)
  await denied('MODEL_PROFILE_DISABLED', '模型已停用')
  simulator.setProfileEnabled(ns, profile, true)
  for (const code of ['FORBIDDEN', 'MODEL_ACCESS_DENIED', 'MODEL_CREDENTIAL_REVOKED']) {
    simulator.failNext(403, code)
    await denied('BOOK_AI_FAILED', 'AI 生成稿件失败，请稍后重试。', 502)
  }
  simulator.failNext(401, 'UNAUTHENTICATED')
  await denied('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未通过中台校验', 503)
  simulator.failNext(503, 'MODEL_AUTHORIZATION_REVOKED')
  await denied('BOOK_AI_FAILED', 'AI 生成稿件失败，请稍后重试。', 502)
  assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, id)).ideas, [])
  assert.equal(simulator.operations.length, 0)
  simulator.failNextSubmit(400, 'MODEL_CONFIG_INVALID')
  await denied('MODEL_CONFIG_UNAVAILABLE', '选题模型配置无效，请联系管理员检查工作台模型设置。', 503)
  simulator.failNextSubmit(500, 'MODEL_CONFIG_UNAVAILABLE')
  await denied('BOOK_AI_FAILED', 'AI 生成稿件失败，请稍后重试。', 502)
  simulator.failNextSubmit(503, 'MODEL_CONFIG_INVALID')
  await denied('BOOK_AI_FAILED', 'AI 生成稿件失败，请稍后重试。', 502)
  assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, id)).ideas, [])
  assert.equal(studioDetailOf(await submit()).ideas.length, 3)
})

test('CY-011 选题预算缺价目、缺账户和余额不足均在发单前拒绝', async (t) => {
  const { ctx, group, id, simulator, submissions } = await setupBook(t, 'bookfund', [])
  const root = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/usage`
  const { cookie, userId } = group.account
  const model = 'synthetic-book-ideas'
  const entitlementId = permissions.openingIdFor(group.namespace)
  const fund = async (unit: string, limitAmount: number) => {
    const response = await ctx.client.request(root + '/budgets', {
      method: 'PUT',
      cookie,
      body: { entitlementId, userId, model, unit, limitAmount },
    })
    assert.equal(response.status, 200, response.text)
  }
  const submit = () => generateIdeas(ctx, group, id, { mode: 'ai' })
  await fund('compute_ms', 100)
  assertError(await submit(), 409, 'PRICING_RULE_MISSING')
  const price = await ctx.client.request(root + '/pricing-rules', {
    method: 'POST',
    cookie,
    body: {
      entitlementId,
      taskKind: 'model_invocation',
      operation: 'book.ideas',
      model,
      terms: [
        { unit: 'total_tokens', estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 },
      ],
    },
  })
  assert.equal(price.status, 201, price.text)
  assertError(await submit(), 409, 'BUDGET_ACCOUNT_MISSING')
  await fund('total_tokens', 99)
  assertError(await submit(), 409, 'BUDGET_EXCEEDED')
  assert.equal(submissions.length, 0)
  assert.deepEqual(studioDetailOf(await snapshotStudio(ctx, group, id)).ideas, [])
  await fund('total_tokens', 100)
  simulator.setAuthorization(group.namespace, 'book-ideas-default', 'revoked', null)
  assertError(await submit(), 403, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(submissions.length, 0)
  simulator.setAuthorization(group.namespace, 'book-ideas-default', 'active', null)
  assert.equal(studioDetailOf(await submit()).ideas.length, 3)
  assert.equal(submissions.length, 1)
})
