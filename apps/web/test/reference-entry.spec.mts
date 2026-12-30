import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { bundle } from './business-host-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'

async function htmlHost(page: Page, base: string, context: unknown) {
  const scripts = await bundle(['host', 'shared'])
  const prefix = base + '/asset-catalog/'
  await page.route(prefix + '**', (route) => {
    const path = new URL(route.request().url()).pathname.slice('/asset-catalog'.length)
    if (path === '/reference.html' || path === '/index.html') {
      const html = readFileSync(new URL('../public/asset-catalog' + path, import.meta.url), 'utf8')
      return route.fulfill({
        contentType: 'text/html',
        body: html.replace(
          />\s*null\s*<\/script>/u,
          () => '>' + JSON.stringify(context).replaceAll('<', '\\u003c') + '</script>',
        ),
      })
    }
    const script = scripts.get(path)
    return script ? route.fulfill({ contentType: 'text/javascript', body: script }) : route.fallback()
  })
}
async function fill(page: Page) {
  await page.getByLabel('标题', { exact: true }).fill('合成访谈 · 灯光')
  await page.getByLabel('来源名称').fill('样片工作室')
  await page.getByLabel('采集时间').fill('2026-11-18T15:43')
  await page.getByLabel('来源链接').fill('https://example.invalid/story')
  await page.getByLabel('原始文案').fill('场记原文，仅本人可见')
  await page.getByLabel('分析摘要').fill('先呈现结果，再回到拍摄现场。')
  await page.getByLabel('关联媒体').selectOption({ label: '灯光图' })
  await page.getByLabel('允许发布摘要').check()
}
async function publishSummary(page: Page, kind: string) {
  await page.getByRole('button', { name: '发布到平台公共库' }).click()
  await expect(page.getByLabel('允许下载')).toHaveCount(0)
  await page.getByLabel('公开标题').fill('灯光访谈摘要')
  await page.getByLabel('我有权公开此版本').check()
  await page.getByRole('button', { name: '确认发布' }).click()
  await expect(page.getByText('已发布到平台公共库')).toBeVisible()
  await page.getByRole('button', { name: '平台公共库', exact: true }).click()
  await page.getByRole('button', { name: '灯光访谈摘要' }).click()
  await expect(page.getByText('先呈现结果，再回到拍摄现场。', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '查看原始资料' })).toHaveCount(0)
  await expect(page.getByText(/场记原文|example\.invalid/u)).toHaveCount(0)
  await page.screenshot({ path: '../../.cache/ref/' + kind + '-public.png', fullPage: true })
  await page.getByRole('button', { name: '撤回发布' }).click()
  await expect(page.getByText('已撤回发布')).toBeVisible()
  await expect(page.getByRole('button', { name: '灯光访谈摘要' })).toHaveCount(0)
}
async function checkPage(page: Page, link: string, kind: string) {
  await page.goto(link)
  await page.getByRole('link', { name: '登记对标资料' }).click()
  await expect(page).toHaveURL(kind === 'html' ? /reference\.html\?/u : /reference\?/u)
  await expect(page.getByLabel('允许发布摘要')).not.toBeChecked()
  await fill(page)
  await page.screenshot({ path: '../../.cache/ref/' + kind + '.png', fullPage: true })
  const button = page.getByRole('button', { name: '存入个人库' })
  await page.route(
    '**/asset-catalog/references',
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(201)
      await route.fulfill({ status: 503, json: { message: '回执中断，请重试' } })
    },
    { times: 1 },
  )
  await button.click()
  await expect(page.getByText('回执中断，请重试')).toBeVisible()
  await expect(page.getByLabel('原始文案')).toHaveValue('场记原文，仅本人可见')
  await button.click()
  await expect(page).toHaveURL(/[?&]id=cat_/u)
  await page.reload()
  await expect(page.getByText('场记原文，仅本人可见', { exact: true })).toBeVisible()
  await expect(page.getByText('https://example.invalid/story', { exact: true })).toBeVisible()
  await expect(page.getByText('待核实', { exact: true })).toBeVisible()
  await page.screenshot({ path: '../../.cache/ref/' + kind + '-detail.png', fullPage: true })
  const id = new URL(page.url()).searchParams.get('id')!
  await page.getByRole('link', { name: '返回个人库' }).click()
  const entries = page.getByRole('button', { name: '合成访谈 · 灯光' })
  await expect(entries).toHaveCount(kind === 'html' ? 1 : 2)
  await entries.first().click()
  await publishSummary(page, kind)
  await page.getByRole('button', { name: '个人库', exact: true }).click()
  await entries.first().click()
  await page.getByRole('link', { name: '查看原始资料' }).click()
  await expect(page.getByText('场记原文，仅本人可见', { exact: true })).toBeVisible()
  return id
}

function checkRequests(requests: string[]) {
  expect(requests).toHaveLength(4)
  for (const request of requests)
    expect(JSON.parse(request)).toMatchObject({
      scope: 'summary',
      usage: 'reference',
      pendingVerification: true,
      sourceUrl: 'https://example.invalid/story',
      text: '场记原文，仅本人可见',
      mediaEntryId: expect.stringMatching(/^cat_/u),
    })
  expect(requests[1]).toEqual(requests[0])
  expect(requests[3]).toEqual(requests[2])
}
async function storeImage(apiBase: string, cookie: string, workspaceId: string, projectId: string) {
  const asset = await uploadCyAsset(apiBase, cookie, workspaceId, projectId, {
    bytes: Buffer.from('89504e470d0a1a0a' + '07'.repeat(88), 'hex'),
    fileName: 'light.png',
    name: '灯光图',
    category: 'image',
    purpose: 'source',
    contentType: 'image/png',
  })
  const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/cy'
  const stored = await permissionApiRequest(apiBase, base + '/asset-catalog/entries', {
    method: 'POST',
    cookie,
    body: {
      requestId: 'media1',
      projectId,
      assetId: asset.assetId,
      version: asset.versionId,
      title: '灯光图',
      category: '样片',
    },
  })
  expect(stored.status, stored.text).toBe(201)
  return { base, asset }
}
test('SH-REF-ENTRY 同账号两端登记、回执中断重试、重开核对私有来源', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = services
    await blockExternal(page, webBase, blocked)
    const { accounts, workspaces, projects } = await prepareWebPermissions(apiBase)
    const { cookie, userId, email } = accounts.cy
    const workspaceId = workspaces.cy
    const projectId = projects.cy.id
    const { base, asset } = await storeImage(apiBase, cookie, workspaceId, projectId)
    await loginBrowserAccount(page, webBase, email)
    const detail = await permissionApiRequest(apiBase, base + '/projects', { method: 'GET', cookie })
    await htmlHost(page, webBase, {
      actor: createHash('sha256').update(userId).digest('hex'),
      projectId,
      detail: detail.body,
    })
    const root = webBase + '/asset-catalog/reference'
    const query = '?workbench=cy&workspaceId=' + workspaceId
    const requests: string[] = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/asset-catalog/references'))
        requests.push(req.postData()!)
    })
    const id = await checkPage(page, webBase + '/asset-catalog/index.html' + query, 'html')
    await page.goto(root + query + '&id=' + id)
    await expect(page.getByText('场记原文，仅本人可见', { exact: true })).toBeVisible()
    const next = await checkPage(page, webBase + '/asset-catalog' + query, 'react')
    await page.goto(root + '.html' + query + '&id=' + next)
    await expect(page.getByText('场记原文，仅本人可见', { exact: true })).toBeVisible()
    await expect(page.getByText(asset.versionId, { exact: true })).toBeVisible()
    const list = await permissionApiRequest(apiBase, base + '/asset-catalog', { method: 'GET', cookie })
    const { entries } = list.body as { entries: { id: string; isReference?: boolean }[] }
    expect(
      entries
        .filter((item) => item.isReference)
        .map((item) => item.id)
        .sort(),
    ).toEqual([id, next].sort())
    expect(list.text).not.toContain('场记原文')
    checkRequests(requests)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

import { context, serve } from './business-host-support.mts'
test('SH-REF-ENTRY 独立 HTML 切号后立即清空未提交原文', async ({ page }) => {
  const scripts = await bundle(['host', 'shared'])
  const state = await serve(page, scripts)
  state.canWrite = true
  const origin = 'http://127.0.0.1'
  await htmlHost(page, origin, context('cy', true))
  await page.route(origin + '/asset-catalog/reference.css', (r) =>
    r.fulfill({
      contentType: 'text/css',
      body: readFileSync(new URL('../public/asset-catalog/reference.css', import.meta.url), 'utf8'),
    }),
  )
  await page.route(origin + '/api/workbench/workspaces/w/workbenches/cy/asset-catalog', (r) =>
    r.fulfill({
      json: { status: 'ok', entries: [], preflight: { entries: 0, versions: 0, holds: 0, unresolved: 0 } },
    }),
  )
  await page.goto(origin + '/asset-catalog/reference.html?workspaceId=w&workbench=cy')
  await page.getByLabel('原始文案').fill('未提交的敏感原文', { timeout: 5000 })
  state.id = 'another'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByLabel('原始文案')).toHaveCount(0)
  await expect(page.getByText(/重新打开/)).toBeVisible()
  expect(state.blocked).toEqual([])
})
