import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { createActiveAccount, acceptInvitation, inviteMember } from './support/permissions-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, requestStudio } from './support/book-studio-http-client.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  createCreationFor,
  createDraftWithAudio,
  createFreePricingRule,
  creationResponseBody,
  fetchCreationCatalog,
  planCreation,
  planCreationFor,
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'
import { bundleFixture } from './support/bundle-fixtures.mts'
import { verifyBookBundles } from './support/book-creation-bundles.mts'

const bundles = bundleFixture()
after(bundles.close)
let harness: BookStudioApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUNDLE_ROOT: bundles.root } })
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

function cyGroup(label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

async function planOf(
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await planCreation(ctx, group, bookId, draftId, body)
  assert.equal(response.status, 200, response.text)
  const parsed = creationResponseBody(response) as { plan: Record<string, unknown> }
  return parsed.plan
}

function freeModelOf(
  catalog: { freeModels: { profileKey: string }[] },
  profileKey: string,
): Record<string, unknown> {
  const model = catalog.freeModels.find((entry) => entry.profileKey === profileKey)
  assert.ok(model, `缺少模型 ${profileKey}`)
  return model as unknown as Record<string, unknown>
}

function freeSubmitCount(modelId: string): number {
  return harness.simulator.operations.filter((entry) => entry.kind === 'submit' && entry.modelId === modelId)
    .length
}

function assertCatalogShape(
  catalog: Awaited<ReturnType<typeof fetchCreationCatalog>>,
  rule: { id: string; version: number },
): void {
  assert.deepEqual(
    catalog.modes.map((mode) => mode.id),
    ['smart', 'random', 'pick', 'follow', 'free'],
  )
  assert.equal(catalog.styles.filter((s) => s.id.startsWith('STY-')).length, 30)
  assert.equal(catalog.styles.length, 34)
  assert.equal(catalog.styles[0]?.id, 'STY-01')
  assert.equal(catalog.styles[29]?.id, 'STY-30')
  assert.equal(new Set(catalog.styles.map((style) => style.layout)).size, 3)
  assert.equal(catalog.layoutCount, 20)
  assert.equal(catalog.maxStyles, 30)
  assert.deepEqual(catalog.sources, [])
  assert.deepEqual(catalog.unavailableSources, [])
  assert.deepEqual(catalog.runs, [])
  assert.equal(catalog.defaultFreeProfileKey, 'free-default')
  const freeModel = freeModelOf(catalog, 'free-default')
  assert.equal(freeModel.modelId, 'synthetic-book-free')
  assert.equal(freeModel.provider, 'http')
  assert.equal(freeModel.displayName, '合成模型 free-default')
  assert.equal(freeModel.available, true)
  const billing = freeModel.billing as Record<string, unknown>
  assert.equal(billing.taskKind, 'book_free')
  assert.equal(billing.operation, 'book.free')
  assert.equal(billing.model, 'synthetic-book-free')
  assert.equal(billing.pricingRuleId, rule.id)
  assert.equal(billing.pricingRuleVersion, rule.version)
  assert.equal((billing.terms as unknown[]).length, 2)
  assert.match(String(billing.digest), /^[0-9a-f]{64}$/u)
  assert.match(String(billing.description), /定价规则/u)
}

async function assertPickPlans(
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  ids: string[],
): Promise<void> {
  const pick = await planOf(group, bookId, draftId, { mode: 'pick', styleIds: ids })
  assert.equal(pick.mode, 'pick')
  assert.equal(pick.bookId, bookId)
  assert.equal(pick.draftId, draftId)
  assert.deepEqual(pick.styleIds, ids)
  assert.ok(ids.includes(String(pick.styleId)))
  assert.ok([0, 1, 2].includes(Number(pick.layout)))
  assert.match(String(pick.seed), /^[0-9a-f]{16}$/u)
  assert.deepEqual(pick.request, { mode: 'pick', styleIds: ids })
  assert.deepEqual(await planOf(group, bookId, draftId, { mode: 'pick', styleIds: ids }), pick)
  for (const invalid of [
    { mode: 'pick', styleIds: [] },
    { mode: 'pick', styleIds: [...ids, 'BOOK-PAPER'] },
    { mode: 'pick', styleIds: [...ids, 'STY-01'] },
    { mode: 'pick', styleIds: ['STY-01', 'STY-01'] },
    { mode: 'pick', styleIds: ['STY-01', 'STY-99'] },
    { mode: 'pick' },
  ]) {
    assertError(await planCreation(ctx, group, bookId, draftId, invalid), 400, 'BOOK_CREATION_STYLE_INVALID')
  }
  assertError(
    await planCreation(ctx, group, bookId, draftId, { mode: 'unknown' }),
    400,
    'BOOK_CREATION_MODE_INVALID',
  )
  assertError(await planCreation(ctx, group, bookId, draftId, {}), 400, 'BOOK_CREATION_MODE_INVALID')
  assertError(
    await planCreation(ctx, group, bookId, draftId, {
      mode: 'pick',
      styleIds: ['STY-01'],
      profileKey: 'free-default',
    }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await planCreation(ctx, group, bookId, draftId, { mode: 'pick', styleIds: [] }),
    400,
    'BOOK_CREATION_STYLE_INVALID',
  )
}

async function assertReproduciblePlans(
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
): Promise<void> {
  const random = await planOf(group, bookId, draftId, { mode: 'random' })
  assert.equal(random.mode, 'random')
  assert.deepEqual(random.request, { mode: 'random' })
  assert.equal((random.ranking as unknown[]).length, 34)
  assert.deepEqual(await planOf(group, bookId, draftId, { mode: 'random' }), random)
  const smart = await planOf(group, bookId, draftId, { mode: 'smart' })
  assert.equal(smart.mode, 'smart')
  assert.deepEqual(smart.request, { mode: 'smart' })
  assert.equal((smart.ranking as unknown[]).length, 34)
  assert.deepEqual(await planOf(group, bookId, draftId, { mode: 'smart' }), smart)
}

async function assertFollowErrors(group: SyntheticGroup, bookId: string, draftId: string): Promise<void> {
  assertError(
    await planCreation(ctx, group, bookId, draftId, { mode: 'follow' }),
    400,
    'BOOK_CREATION_SOURCE_INVALID',
  )
  assertError(
    await planCreation(ctx, group, bookId, draftId, {
      mode: 'follow',
      sourceExportId: 'final-not-exists',
    }),
    400,
    'BOOK_CREATION_SOURCE_INVALID',
  )
}

async function assertFreePlan(
  group: SyntheticGroup,
  bookId: string,
  draftId: string,
  rule: { id: string; version: number },
  billingDigest: unknown,
): Promise<void> {
  const free = await planOf(group, bookId, draftId, {
    mode: 'free',
    profileKey: 'free-default',
    brief: '  用三步讲清楚晨间习惯  ',
  })
  assert.equal(free.mode, 'free')
  assert.equal(free.brief, '用三步讲清楚晨间习惯')
  assert.equal((free.request as Record<string, unknown>).brief, '  用三步讲清楚晨间习惯  ')
  const planModel = free.model as Record<string, unknown>
  assert.equal(planModel.profileKey, 'free-default')
  assert.equal(planModel.modelId, 'synthetic-book-free')
  const planBilling = free.billing as Record<string, unknown>
  assert.equal(planBilling.pricingRuleId, rule.id)
  assert.equal(planBilling.digest, billingDigest)
  assertError(
    await planCreation(ctx, group, bookId, draftId, {
      mode: 'free',
      brief: '使用不存在的模型',
      profileKey: 'missing-model',
    }),
    422,
    'BOOK_CREATION_MODEL_UNAVAILABLE',
  )
  assertError(
    await planCreation(ctx, group, bookId, draftId, { mode: 'free', brief: '   ' }),
    400,
    'BOOK_CREATION_BRIEF_INVALID',
  )
  assert.equal(freeSubmitCount('synthetic-book-free'), 0)
}

async function assertBatchValidation(group: SyntheticGroup, bookId: string): Promise<void> {
  assertError(
    await requestStudio(ctx, group, bookId, {
      method: 'POST',
      suffix: '/creation/batch',
      body: { batchId: 'bad id!', items: [] },
    }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await batchCreation(ctx, group, bookId, { batchId: 'empty-batch', items: [] }),
    400,
    'INVALID_BOOK_INPUT',
  )
}

async function assertCreationAccess(group: SyntheticGroup, bookId: string, draftId: string): Promise<void> {
  const anonymous = await requestStudio(ctx, group, bookId, {
    method: 'GET',
    suffix: '/creation',
    cookie: '',
  })
  assert.equal(anonymous.status, 401)
  const other = await cyGroup('catalogother')
  const cross = await requestStudio(ctx, other, bookId, {
    method: 'GET',
    suffix: '/creation',
  })
  assert.equal(cross.status, 404)
  assert.equal((cross.body as { code: string }).code, 'BOOK_NOT_FOUND')
  const email = 'cy012-viewer@example.test'
  const viewer = await createActiveAccount(ctx, email, 'CY-012 只读成员')
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerPlan = await planCreationFor(ctx, group, bookId, draftId, {
    request: { mode: 'pick', styleIds: ['STY-01'] },
    cookie: viewer.cookie,
  })
  assert.equal(viewerPlan.status, 200, viewerPlan.text)
  const viewerFreeCreate = await createCreationFor(ctx, group, bookId, draftId, {
    request: { mode: 'free', brief: '只读成员不能执行自由创作', profileKey: 'free-default' },
    cookie: viewer.cookie,
  })
  assert.equal(viewerFreeCreate.status, 403)
  assert.equal((viewerFreeCreate.body as { code: string }).code, 'ROLE_FORBIDDEN')
  const afterAccess = await fetchCreationCatalog(ctx, group, bookId)
  assert.deepEqual(afterAccess.runs, [])
}

test(
  'CY-012 目录与计划：五种模式、30 款风格边界、可复现匹配与自由创作模型计费展示',
  { timeout: 180000 },
  async () => {
    const group = await cyGroup('catalog')
    seedFreeProfiles(harness, group.namespace)
    const rule = await createFreePricingRule(ctx, group)
    const book = await importStudioBook(ctx, group, studioPdf())
    const draft = await createDraftWithAudio(ctx, group, book.id)
    const catalog = await fetchCreationCatalog(ctx, group, book.id)
    assertCatalogShape(catalog, rule)
    const ids = catalog.styles.slice(0, 30).map((style) => style.id)
    await assertPickPlans(group, book.id, draft.id, ids)
    await assertReproduciblePlans(group, book.id, draft.id)
    await assertFollowErrors(group, book.id, draft.id)
    const billing = freeModelOf(catalog, 'free-default').billing as Record<string, unknown>
    await assertFreePlan(group, book.id, draft.id, rule, billing.digest)
    await assertBatchValidation(group, book.id)
    await assertCreationAccess(group, book.id, draft.id)
  },
)

test('CY-012 授权图鉴风格可指定、随机和匹配，排除特效及失效版本', async () => {
  const { createTemplate, retireTemplate } = await import('./support/gallery-http-client.mts')
  const group = await cyGroup('catalog-extra')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const add = (name: string, kind: string, status = 'authorized') =>
    createTemplate(ctx, group, {
      name,
      style: { name, kind, entryId: null, library: 'opus', family: '漫画', note: '合成插画' },
      cover: { source: 'source', label: '合成封面' },
      preview: null,
      authorization: { status, scope: '图书创作合成样例', licenseId: 'SYNTHETIC', expiresAt: null },
    })
  const active = await add('漫画故事', 'style')
  await add('漫画特效', 'effect')
  await add('漫画未授权', 'style', 'unauthorized')
  const read = () => fetchCreationCatalog(ctx, group, book.id)
  const catalog = await read()
  assert.equal(catalog.styles.length, 35)
  const style = catalog.styles.find((s) => s.name === '漫画故事')
  assert.ok(style)
  assert.equal(style.layoutName, '漫画分镜')
  const request = { mode: 'pick', styleIds: [style.id] }
  const selected = await planOf(group, book.id, draft.id, request)
  assert.equal(selected.styleId, style.id)
  assert.equal(selected.layoutName, '漫画分镜')
  for (const mode of ['smart', 'random']) {
    const plan = await planOf(group, book.id, draft.id, { mode })
    assert.ok((plan.ranking as { styleId: string }[]).some((row) => row.styleId === style.id))
  }
  assert.equal((await retireTemplate(ctx, group, active.templateId, 1)).status, 200)
  assert.equal((await read()).styles.length, 34)
  assertError(await planCreation(ctx, group, book.id, draft.id, request), 400, 'BOOK_CREATION_STYLE_INVALID')
})

test('CY-012/CY-015 共享随包按来源进入一键和批量，隔离私有，拒绝下架后的冻结重试', async () => {
  await verifyBookBundles(harness, bundles)
})
