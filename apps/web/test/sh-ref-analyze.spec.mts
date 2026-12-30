import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { bundle, context, serve } from './business-host-support.mts'

const htmlFile = (name: string) =>
  readFileSync(new URL('../public/asset-catalog/analyze.' + name, import.meta.url), 'utf8')
const reference = {
  id: 'cat_spring',
  referenceId: 'spring',
  title: '春日海岸 · 开店前的三分钟',
  summary: '海边书店的早晨',
  text: '风吹起门帘，推门切至新书。',
  sourceLabel: '样片笔记',
  collectedAt: '2026-03-10T09:00:00Z',
  usage: 'analysis',
  scope: 'private',
  pendingVerification: true,
  version: 'ref_spring',
}
async function offline(page: Page) {
  const html = htmlFile('html')
  const state = await serve(page, await bundle(['host', 'shared']))
  state.canWrite = true
  const origin = 'http://127.0.0.1'
  const api = origin + '/api/workbench/workspaces/w/workbenches/cy'
  const path = api + '/asset-catalog/' + reference.id
  await page.route(origin + '/analyze.css', (r) =>
    r.fulfill({ contentType: 'text/css', body: htmlFile('css') }),
  )
  await page.route(origin + '/analyze.html**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: html.replace(/>\s*null\s*<\/script>/u, '>' + JSON.stringify(context('cy', true)) + '</script>'),
    }),
  )
  await page.route(path + '/reference', (r) => r.fulfill({ json: { status: 'ok', reference } }))
  const profile = {
    profileKey: 'sample',
    modelId: 'sample-v1',
    purpose: 'text.generate',
    displayName: '写作模型 · 离线模拟',
    provider: 'http',
    configVersion: 1,
    available: true,
    capabilities: ['text.generate'],
    parameters: {},
    rateLimit: null,
    unavailableReason: null,
    authorization: { authorized: true, state: 'active', expiresAt: null },
  }
  await page.route(api + '/models/capabilities**', (r) =>
    r.fulfill({ json: { status: 'ok', profiles: [profile] } }),
  )
  const calls: Record<string, unknown>[] = []
  await page.route(path + '/analysis', (r) => {
    calls.push(r.request().postDataJSON())
    if (calls.length === 1) return r.abort()
    return r.fulfill({
      json: {
        status: 'ok',
        analysis: {
          state: 'succeeded',
          source: reference,
          suggestion:
            '用开门声串联三个镜头。\n\n01　门帘被海风吹起，店主翻开营业牌。\n02　推近书页，纸张声接住海浪声。\n03　定格手写书签，落字「今天，从哪一页开始？」',
          fee: '0.032',
        },
      },
    })
  })
  await page.goto(origin + '/analyze.html?id=' + reference.id)
  return { state, calls }
}
test('SH-REF-ANALYZE 独立 HTML 只在确认后提交，断线重开只查原单', async ({ page }) => {
  const { state, calls } = await offline(page)
  await expect(page.getByText(reference.title)).toBeVisible()
  await page.getByLabel('我的内容', { exact: true }).fill('为海边书店设计一段开场，突出手写书签。')
  await page.getByLabel('建议类型').selectOption('storyboard')
  expect(calls).toHaveLength(0)
  await page.getByLabel(/确认/).check()
  await page.getByRole('button', { name: '开始分析' }).click()
  await expect(page.getByText(/可查原单/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '查原单' }).click()
  await expect(page.getByLabel('创作建议稿')).toHaveValue(/ref_spring/)
  expect(calls.map((c) => c.mode)).toEqual(['submit', 'lookup'])
  expect(calls[1]?.requestId).toBe(calls[0]?.requestId)
  expect(calls[1]).not.toHaveProperty('content')
  await page.screenshot({ path: '../../.cache/an-html.png', fullPage: true })
  state.id = 'other'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText(reference.title)).toHaveCount(0)
  expect(state.blocked).toEqual([])
})

import { createHash, randomUUID } from 'node:crypto'
import { withAssistant, login, observePosts, type Harness } from './support/qa-ica-browser.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from '../../api/test/support/model-budget-test-api.mts'
import { openingIdFor } from '../../api/test/support/permissions-http-flow.mts'

async function sample(h: Harness, workbench: 'ic' | 'cy' | 'jm') {
  const { group, project } = await h.scenario('advice' + workbench, workbench)
  const { account, workspaceId, namespace } = group
  const model = 'synthetic-reference-v1'
  seedLProfile(h.modelSimulator, namespace, { profileKey: 'sample', modelId: model, parameters: {} })
  await configureTestModelBudget(h.base, account, {
    workspaceId,
    workbench,
    entitlementId: openingIdFor(namespace),
    model,
    operation: 'text.generate',
  })
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/' + workbench
  const { cookie, userId } = account
  const client = h.context().client
  const detail = await client.request(base + '/projects', { cookie })
  expect(detail.status).toBe(200)
  const saved = await client.request(base + '/asset-catalog/references', {
    cookie,
    method: 'POST',
    body: {
      requestId: randomUUID(),
      referenceId: randomUUID(),
      title: reference.title,
      text: reference.text,
      summary: reference.summary,
      sourceLabel: reference.sourceLabel,
      collectedAt: reference.collectedAt,
      usage: 'analysis',
    },
  })
  expect(saved.status, saved.text).toBe(201)
  const { id, version } = (saved.body as { reference: { id: string; version: string } }).reference
  const scope = {
    actor: createHash('sha256').update(userId).digest('hex'),
    detail: detail.body,
    projectId: project.id,
  }
  const query = new URLSearchParams({ id, workspaceId, workbench, projectId: project.id })
  return { scope, query, cookie, version }
}
async function linkHtml(page: Page, origin: string, scope: unknown) {
  const scripts = await bundle(['host', 'shared'])
  await page.route(origin + '/asset-catalog/**', (route) => {
    const file = new URL(route.request().url()).pathname.slice('/asset-catalog/'.length)
    if (['analyze.html', 'reference.html'].includes(file)) {
      const raw = readFileSync(new URL('../public/asset-catalog/' + file, import.meta.url), 'utf8')
      const body = raw.replace(
        />\s*null\s*<\/script>/u,
        () => '>' + JSON.stringify(scope).replaceAll('<', '\\u003c') + '</script>',
      )
      return route.fulfill({ contentType: 'text/html', body })
    }
    const script = scripts.get('/' + file)
    return script ? route.fulfill({ contentType: 'text/javascript', body: script }) : route.fallback()
  })
}
function capturePath(suffix: string) {
  return suffix ? '../../.cache/an-linked.png' : '../../.cache/an-react.png'
}
async function edit(page: Page, version: string, projectId: string) {
  const draft = page.getByLabel('创作建议稿')
  await expect(draft).toHaveValue(new RegExp(version))
  await expect(draft).toHaveValue(/样片笔记 · 待核实/)
  const updated = '定稿 · 海边书店\n' + (await draft.inputValue())
  await draft.fill(updated)
  const delivered = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/projects/' + projectId + '/drafts'),
  )
  await page.getByRole('button', { name: '保存到项目草稿' }).click()
  expect((await delivered).postDataJSON()).toMatchObject({ text: updated, references: [] })
  await page.getByRole('link', { name: '继续编辑' }).click()
  await page.getByTestId('draft-open').first().click()
  const editor = page.getByTestId('draft-edit-text')
  await expect(editor).toHaveValue(updated)
  await editor.fill(updated + '\n第二版')
  await page.getByTestId('draft-save-version').click()
  await expect(page.getByTestId('draft-item').first()).toHaveAttribute('data-current-version', '2')
  await page.reload()
  await page.getByTestId('draft-open').first().click()
  await expect(editor).toHaveValue(updated + '\n第二版')
}
test('SH-REF-ANALYZE 双端与三台联验，原单回查后保存并继续编辑', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    page.setDefaultTimeout(15000)
    const calls = observePosts(page, '/analysis')
    for (const workbench of ['cy', 'ic', 'jm'] as const) {
      const { scope, query, cookie, version } = await sample(h, workbench)
      await login(page, origin, cookie)
      if (workbench === 'cy') await linkHtml(page, origin, scope)
      for (const suffix of workbench === 'cy' ? ['.html', ''] : ['']) {
        const crossRead = !suffix && workbench === 'cy'
        let start = calls.length
        const entry = origin + '/asset-catalog/reference' + suffix + '?' + query
        await page.goto(entry)
        await page.getByRole('link', { name: '分析对标资料' }).click({ timeout: 10000 })
        await expect(page.getByText(reference.title)).toBeVisible()
        if (crossRead) {
          await page.getByRole('button', { name: '查原单' }).click({ timeout: 8000 })
          await expect(page.getByLabel('创作建议稿')).toHaveValue(new RegExp(version))
          expect(calls.slice(start).map((c) => c.mode)).toEqual(['lookup'])
          expect(calls[start]?.requestId).toBe(calls[0]?.requestId)
          await page.getByRole('button', { name: '新建分析' }).click()
          start = calls.length
        }
        await page.getByLabel('我的内容', { exact: true }).fill('为海边书店设计一段开场，突出手写书签。')
        await page
          .getByLabel('建议类型')
          .selectOption({ cy: 'storyboard', ic: 'topic', jm: 'copy' }[workbench])
        expect(calls).toHaveLength(start)
        if (workbench === 'cy')
          await page.screenshot({
            path: capturePath(suffix),
            fullPage: true,
          })
        await page.getByLabel(/确认发送/).check()
        await page.getByRole('button', { name: '开始分析' }).click()
        await expect(page.getByLabel('创作建议稿')).toHaveValue(new RegExp(version), { timeout: 16000 })
        await page.reload()
        await page.getByRole('button', { name: '查原单' }).click()
        await edit(page, version, scope.projectId)
        expect(calls[start]).toMatchObject({ version, projectId: scope.projectId, confirmFee: true })
        expect(calls[start + 1]).toMatchObject({ version, requestId: calls[start]!.requestId })
        expect(calls.slice(start).map((c) => c.mode)).toEqual(['submit', 'lookup'])
      }
    }
  })
})
