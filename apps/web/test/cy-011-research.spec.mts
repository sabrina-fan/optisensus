import { studioPdf } from '../../api/test/support/book-studio-fixture.mts'
import { researchModel } from './cy-011-research-model.mts'
import { test, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorRuntime, closeParts, type EditorRuntime } from './support/editor-web-infra.mts'
import { uploadPdf } from './support/cy-011-book-studio-flow.mts'
import {
  inviteMember,
  acceptInvitation,
  createWorkspace,
  createProject,
  grantEntitlement,
  createSessionAccount,
} from './support/permissions-web-api.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'

const run = '0123456789abcdef'
const other = 'bbbbbbbbbbbbbbbb'
const referenceId = '0123012301230123'
const profileKey = 'book-ideas-default'
const modelId = 'synthetic-book-ideas'

async function seed(r: EditorRuntime, workspaceId: string, ownerNamespace: string, id: string) {
  const { connectBookStore } = (await import(
    new URL('../../api/dist/book-store.js', import.meta.url).href
  )) as typeof import('../../api/src/book-store.ts')
  const store = await connectBookStore(r.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!)
  const refs = [
    { id: referenceId, researchRun: run, caption: '晨读节奏', account: '读书甲' },
    { id: '2222222222222222', researchRun: other, caption: '晚间翻页', account: '读书乙' },
    { id: '3333333333333333', caption: '手动记录', account: '读书丙' },
  ]
  try {
    await store.saveStudio({ workspaceId, ownerNamespace, workbench: 'cy' }, id, 0, {
      schemaVersion: 1,
      ideas: [],
      drafts: [],
      activeDraft: null,
      updatedAt: new Date().toISOString(),
      references: refs.map((entry) => ({
        ...entry,
        source: '离线样例',
        category: 'mixed',
        created: '2026-12-27',
        video: null,
      })),
    })
  } finally {
    await store.disconnect()
  }
}

async function visit(page: Page, url: string, cookie: string) {
  await page.context().clearCookies()
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ url: new URL(url).origin, name: cookie.slice(0, split), value: cookie.slice(split + 1) }])
  await page.goto(url)
  await expect(page.getByTestId('book-studio-workspace')).toBeVisible()
}

async function prepare(page: Page, r: EditorRuntime, model: Awaited<ReturnType<typeof researchModel>>) {
  const api = r.api.base
  const user = await createSessionAccount(api, 'research@example.test', '选稿成员')
  const workspaceId = await createWorkspace(api, user.email, '选稿空间')
  const ns = await grantEntitlement(api, user.cookie, workspaceId, 'cy')
  const project = await createProject(api, user.cookie, workspaceId, 'cy', '选稿项目')
  const { sim } = model
  seedLProfile(sim, ns, { profileKey, modelId, purpose: 'book.ideas', parameters: {} })
  sim.publish(ns, profileKey, {})
  await configureWebModelBudget(api, user, {
    workspaceId,
    workbench: 'cy',
    model: modelId,
    operation: 'book.ideas',
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
  const url = r.web.base + '/workbench/cy/projects/' + project.id + '/books?workspaceId=' + workspaceId
  await visit(page, url, user.cookie)
  const imported = page.waitForResponse(
    (res) => res.url().endsWith('/books') && res.request().method() === 'POST',
  )
  await uploadPdf(page)
  const { book } = (await (await imported).json()) as { book: { id: string } }
  await seed(r, workspaceId, ns, book.id)
  await page.reload()
  return { api, ns, user, workspaceId, sim, url, id: book.id, reply: model.reply }
}

async function withResearch(page: Page, check: (ctx: Context) => Promise<void>) {
  const model = await researchModel()
  const r = await startEditorRuntime({ extraRoutes: model.routes, batchLabel: 'cyresearch' }).catch(
    async (error) => {
      await model.close()
      throw error
    },
  )
  const blocked: string[] = []
  try {
    await blockExternal(page, r.web.base, blocked)
    const ctx = await prepare(page, r, model)
    await check(ctx)
    expect(blocked).toEqual([])
  } finally {
    try {
      await closeParts(r)
    } finally {
      await model.close()
    }
  }
}

test('CY-011 只用本书已保存调研轮次出稿，失败重放、引用与选稿重开', async ({ page }) => {
  await withResearch(page, async (ctx) => {
    await page.getByTestId('book-studio-ideas-mode').selectOption('ai')
    const picker = page.getByLabel('选题参考范围')
    await expect(picker).toBeVisible()
    await picker.selectOption(run)
    await page
      .getByTestId('book-studio-ideas-panel')
      .screenshot({ path: test.info().outputPath('scope.png') })
    expect(ctx.sim.operations).toHaveLength(0)
    await failures(page, ctx)
    await selectDraft(page, ctx)
    await anotherBook(page, ctx)
    await configuredIdeas(page, ctx)
    await readOnly(page, ctx)
  })
})

type Context = Awaited<ReturnType<typeof prepare>>
async function submitIdeas(page: Page) {
  const result = page.waitForResponse(
    (res) => res.url().endsWith('/ideas') && res.request().method() === 'POST',
  )
  await page.getByTestId('book-studio-generate-ideas').click()
  return result
}

async function generate(page: Page, status: number) {
  const response = await submitIdeas(page)
  expect(response.status(), await response.text()).toBe(status)
  const data = response.request().postDataJSON() as { idempotencyKey: string }
  expect(data).toMatchObject({ mode: 'ai', researchRun: run, profileKey })
  await expect(page.getByTestId('book-studio-workspace')).toHaveAttribute('data-busy', '')
  return data.idempotencyKey
}

async function failures(page: Page, ctx: Context) {
  const { sim, ns } = ctx
  sim.setAuthorization(ns, profileKey, 'revoked', null)
  await generate(page, 403)
  expect(sim.operations).toHaveLength(0)
  sim.setAuthorization(ns, profileKey, 'active', null)
  const key = await generate(page, 422)
  await expect(page.getByTestId('book-studio-error')).toContainText('没有绑定')
  expect(sim.operations).toHaveLength(1)
  const request = sim.requests.find((req) => req.method === 'POST' && req.path.endsWith('/invocations'))
  const input = JSON.stringify(request?.body)
  expect(input).toContain('晨读节奏')
  expect(input).not.toMatch(/晚间翻页|手动记录/u)
  await page.reload()
  await page.getByTestId('book-studio-ideas-mode').selectOption('ai')
  await page.getByLabel('选题参考范围').selectOption(run)
  expect(await generate(page, 422)).toBe(key)
  expect(sim.operations).toHaveLength(1)
  await expect(page.getByTestId('book-studio-idea')).toHaveCount(0)
}

async function selectDraft(page: Page, ctx: Context) {
  const { sim, ns } = ctx
  const first = sim.invocation(ns, sim.operations[0]!.invocationId)!
  const ideas = syntheticIdeas()
  ctx.reply(JSON.stringify({ ideas }))
  await page.getByRole('button', { name: '放弃重试' }).click()
  await lostReply(page, ctx, first.idempotencyKey)
  const cards = page.getByTestId('book-studio-idea')
  await expect(cards).toHaveCount(3)
  const card = cards.first()
  await card.getByText(/引用参考/u).click()
  await expect(card).toContainText('读书甲 · 晨读节奏')
  await expect(card).not.toContainText('晚间翻页')
  await card.screenshot({ path: test.info().outputPath('idea.png') })
  await card.getByRole('button', { name: '按此稿制作' }).click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  await page.reload()
  await draft.getByText(/引用参考/u).click()
  await expect(draft).toContainText(run)
  await expect(draft).toContainText('读书甲 · 晨读节奏')
  await expect(draft).not.toContainText('手动记录')
  await draft
    .locator('details')
    .first()
    .screenshot({ path: test.info().outputPath('draft.png') })
  await expect(cards).toHaveCount(3)
}

async function readOnly(page: Page, ctx: Context) {
  const { api, user, workspaceId, url, sim } = ctx
  const viewer = await createSessionAccount(api, 'research-viewer@example.test', '只读成员')
  const invitation = await inviteMember(api, user.cookie, workspaceId, viewer.email, 'viewer')
  await acceptInvitation(api, viewer.cookie, invitation)
  const before = sim.operations.length
  await visit(page, url, viewer.cookie)
  await page.getByTestId('book-studio-book-select').selectOption(ctx.id)
  await expect(page.getByTestId('book-studio-generate-ideas')).toBeDisabled()
  await expect(page.getByTestId('book-studio-select-idea').first()).toBeDisabled()
  const path = '/api/workbench/workspaces/' + workspaceId + '/workbenches/cy/books/' + ctx.id + '/ideas'
  const denied = await page.request.post(new URL(path, url).href, { data: { mode: 'ai', researchRun: run } })
  expect(denied.status()).toBe(403)
  expect(sim.operations).toHaveLength(before)
}

async function lostReply(page: Page, ctx: Context, previous: string) {
  const endpoint = new URL(
    '/api/workbench/workspaces/' + ctx.workspaceId + '/workbenches/cy/books/' + ctx.id + '/ideas',
    ctx.url,
  )
  let key = ''
  await page.route(
    endpoint.href,
    async (route) => {
      key = (route.request().postDataJSON() as { idempotencyKey: string }).idempotencyKey
      const accepted = await route.fetch({ maxRedirects: 0 })
      expect(accepted.status()).toBe(200)
      await route.abort('failed')
    },
    { times: 1 },
  )
  await page.getByTestId('book-studio-generate-ideas').click()
  await expect(page.getByTestId('book-studio-error')).toBeVisible()
  expect(key).not.toBe(previous)
  expect(ctx.sim.operations).toHaveLength(2)
  expect(await generate(page, 200)).toBe(key)
  expect(ctx.sim.operations).toHaveLength(2)
}

async function anotherBook(page: Page, ctx: Context) {
  const result = page.waitForResponse(
    (res) => res.url().endsWith('/books') && res.request().method() === 'POST',
  )
  await page.getByTestId('book-studio-pdf-input').setInputFiles({
    name: '另一本.pdf',
    mimeType: 'application/pdf',
    buffer: studioPdf(['前言', '目录', '介绍', '实操步骤 新书'.repeat(70)]),
  })
  const { book } = (await (await result).json()) as { book: { id: string } }
  expect(book.id).not.toBe(ctx.id)
  const select = page.getByTestId('book-studio-book-select')
  await expect(select).toHaveValue(book.id)
  await page.getByTestId('book-studio-ideas-mode').selectOption('ai')
  await expect(page.getByLabel('选题参考范围')).toHaveCount(0)
  const path = '/api/workbench/workspaces/' + ctx.workspaceId + '/workbenches/cy/books/' + book.id + '/ideas'
  const denied = await page.request.post(new URL(path, ctx.url).href, {
    data: { mode: 'ai', researchRun: run },
  })
  expect(denied.status()).toBe(422)
  expect(await denied.json()).toMatchObject({ code: 'BOOK_NO_IDEAS' })
  expect(ctx.sim.operations).toHaveLength(2)
  await select.selectOption(ctx.id)
  await expect(page.getByTestId('book-studio-idea')).toHaveCount(3)
}

function syntheticIdeas() {
  return [1, 2, 3].map((n) => ({
    title: '合成选题' + n,
    category: 'pages',
    script: '每天晨读一页并整理要点。'.repeat(10),
    pageRefs: [4],
    referenceIds: [referenceId],
  }))
}

async function configuredIdeas(page: Page, ctx: Context) {
  const { sim, ns, workspaceId } = ctx
  const key = 'ideas-selected'
  seedLProfile(sim, ns, {
    profileKey: key,
    modelId,
    purpose: 'book.ideas',
    parameters: { reasoning_effort: { type: 'enum', enum: ['low', 'xhigh'] } },
  })
  sim.publish(ns, key, {})
  const base = '/api/workbench/workspaces/' + workspaceId + '/workbenches/cy'
  const endpoint = new URL(base + '/models/selections/book.ideas', ctx.url)
  const defaultParameters = { reasoning_effort: 'xhigh' }
  const saved = await page.request.put(endpoint.href, { data: { profileKey: key, defaultParameters } })
  expect(saved.status(), await saved.text()).toBe(200)
  await page.getByTestId('book-studio-ideas-mode').selectOption('ai')
  await page.getByLabel('选题参考范围').selectOption(run)
  ctx.reply(JSON.stringify({ ideas: syntheticIdeas() }))
  const response = await submitIdeas(page)
  expect(response.status(), await response.text()).toBe(200)
  expect(response.request().postDataJSON()).not.toHaveProperty('profileKey')
  const submission = sim.requests.findLast(
    (req) => req.method === 'POST' && req.path.endsWith('/invocations'),
  )
  expect(submission?.body).toMatchObject({ profileKey: key, parameters: defaultParameters })
  expect(JSON.stringify(submission?.body)).toContain('晨读节奏')
  expect(JSON.stringify(submission?.body)).not.toMatch(/晚间翻页|手动记录/u)
  await expect(page.getByTestId('book-studio-idea')).toHaveCount(6)
  await page
    .getByTestId('book-studio-ideas-panel')
    .screenshot({ path: test.info().outputPath('selection.png') })
}

test('SH-004/CY-011 网页读到空配置后管理员首配，选题按到达时的本台档案提交', async ({ page }) => {
  await withResearch(page, async (ctx) => {
    const { sim, ns, workspaceId, url } = ctx
    const selected = 'ideas-first-selection'
    seedLProfile(sim, ns, {
      profileKey: selected,
      modelId,
      purpose: 'book.ideas',
      parameters: { reasoning_effort: { type: 'enum', enum: ['low', 'xhigh'] } },
    })
    sim.publish(ns, selected, {})
    const base = '/api/workbench/workspaces/' + workspaceId + '/workbenches/cy'
    const endpoint = new URL(base + '/books/' + ctx.id + '/ideas', url)
    const selection = new URL(base + '/models/selections/book.ideas', url)
    const defaultParameters = { reasoning_effort: 'xhigh' }
    await page.getByTestId('book-studio-ideas-mode').selectOption('ai')
    await page.getByLabel('选题参考范围').selectOption(run)
    ctx.reply(JSON.stringify({ ideas: syntheticIdeas() }))
    const lookup = page.waitForResponse(
      (res) =>
        res.url() === new URL(base + '/models/selections', url).href && res.request().method() === 'GET',
    )
    let configured = false
    await page.route(
      endpoint.href,
      async (route) => {
        expect(route.request().method()).toBe('POST')
        expect(route.request().postDataJSON()).toMatchObject({ mode: 'ai', profileKey, researchRun: run })
        const before = await lookup
        expect(before.status()).toBe(200)
        expect(await before.json()).toMatchObject({ selections: [] })
        expect(sim.operations).toHaveLength(0)
        const saved = await page.request.put(selection.href, {
          data: { profileKey: selected, defaultParameters },
        })
        expect(saved.status()).toBe(200)
        configured = true
        await route.continue()
      },
      { times: 1 },
    )
    const response = await submitIdeas(page)
    expect(configured).toBe(true)
    expect(response.request().postDataJSON()).toMatchObject({ profileFallback: true })
    expect(response.status()).toBe(200)
    const submissions = sim.requests.filter(
      (req) => req.method === 'POST' && req.path.endsWith('/invocations'),
    )
    expect(submissions).toHaveLength(1)
    expect(submissions[0]?.body).toMatchObject({ profileKey: selected, parameters: defaultParameters })
    await expect(page.getByTestId('book-studio-idea')).toHaveCount(3)
    await page
      .getByTestId('book-studio-ideas-panel')
      .screenshot({ path: test.info().outputPath('first-config.png') })
  })
})
