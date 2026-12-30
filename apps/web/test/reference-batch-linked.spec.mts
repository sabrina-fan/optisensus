import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { batchScripts, sourceFile } from './reference-batch-fixtures.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'

async function mountHtml(page: Page, address: string, scope: unknown) {
  const scripts = await batchScripts()
  for (const name of ['reference', 'reference-batch']) {
    const html = readFileSync(new URL('../public/asset-catalog/' + name + '.html', import.meta.url), 'utf8')
    await page.route(address + '/' + name + '.html**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: html.replace(
          />\s*null\s*<\/script>/u,
          () => '>' + JSON.stringify(scope).replaceAll('<', '\\u003c') + '</script>',
        ),
      }),
    )
  }
  await page.route(/\/asset-catalog\/[^/]+\.m?js$/u, (route) => {
    const body = scripts.get(new URL(route.request().url()).pathname.slice('/asset-catalog'.length))
    return body ? route.fulfill({ contentType: 'text/javascript', body }) : route.fallback()
  })
}

async function observeWrites(page: Page, endpoint: string) {
  const ids: string[] = []
  const inputs: Record<string, unknown>[] = []
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') writes.push(req.url())
  })
  await page.route(endpoint, async (route) => {
    inputs.push(route.request().postDataJSON() as Record<string, unknown>)
    const response = await route.fetch({ maxRedirects: 0 })
    expect(response.ok(), await response.text()).toBe(true)
    const data = (await response.json()) as { reference: { id: string } }
    ids.push(data.reference.id)
    if (ids.length === 2) return route.abort('failed')
    return route.fulfill({ response })
  })
  return { ids, writes, inputs }
}

async function importFile(page: Page, format: string, ids: string[], writes: string[], kind: string) {
  await page.reload()
  const file = page.getByLabel('选择资料文件')
  const status = page.locator('.ref-batch [role=status]')
  const before = writes.length
  await file.setInputFiles(await sourceFile(format))
  await expect(status).toContainText('可导入 2 条')
  await page.getByRole('button', { name: '取消预览' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(0)
  expect(writes).toHaveLength(before)
  await file.setInputFiles(await sourceFile(format))
  await page.getByRole('button', { name: '确认导入' }).click()
  if (before === 0) {
    await expect(status).toContainText('待重试 1 条')
    await page.getByRole('button', { name: '仅重试失败行' }).click()
    await expect(status).toContainText('已保存 2 条')
    expect(ids[2]).toBe(ids[1])
    expect(ids[0]).not.toBe(ids[1])
  } else {
    await expect(status).toContainText('已保存 2 条')
    expect(ids.slice(before)).toEqual(ids.slice(0, 2))
  }
  await expect(status).toContainText('需修正 2 条')
  if (format === 'xlsx') {
    await page.locator('tbody summary').first().click()
    await page.screenshot({ path: '../../.cache/refbatch/linked-' + kind + '.png', fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.setViewportSize({ width: 1180, height: 760 })
  }
}

async function verifySaved(apiBase: string, path: string, cookie: string, other: string, ids: string[]) {
  const list = await permissionApiRequest(apiBase, path, { cookie })
  expect(list.body.entries).toHaveLength(2)
  for (const [i, id] of ids.slice(0, 2).entries()) {
    const url = path + '/' + id + '/reference'
    const detail = await permissionApiRequest(apiBase, url, { cookie })
    expect(detail.body.reference).toMatchObject({
      id,
      scope: 'private',
      pendingVerification: true,
      usage: 'reference',
      ...(i === 0
        ? {
            title: '雨后的江岸',
            collectedAt: '2026-11-09T00:30:00.000Z',
            sourceLabel: '自采手记',
            summary: '转场与环境声',
            sourceUrl: 'https://example.invalid/shore',
          }
        : {
            title: '街角的早餐店',
            collectedAt: '2026-11-08T15:00:00.000Z',
            sourceLabel: '个人访谈',
            summary: '开场对白',
            text: '一碗热汤，一天的开始。',
          }),
    })
    expect([403, 404]).toContain((await permissionApiRequest(apiBase, url, { cookie: other })).status)
  }
}

async function verifyRejected(
  apiBase: string,
  path: string,
  cookie: string,
  other: string,
  input: Record<string, unknown>,
) {
  const post = (body: unknown, session = cookie) =>
    permissionApiRequest(apiBase, path + '/references', { method: 'POST', cookie: session, body })
  expect((await post({ ...input, title: '同一请求改标题' })).status).toBe(409)
  expect((await post({ ...input, requestId: 'invalid', sourceLabel: '' })).status).toBe(400)
  expect([403, 404]).toContain((await post(input, other)).status)
  expect((await permissionApiRequest(apiBase, path, { cookie })).body.entries).toHaveLength(2)
}

test('SH-REF-BATCH 同账号三格式重开、回执丢失重试、私有回读及越权拒绝', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = services
    await blockExternal(page, webBase, blocked, [])
    const { accounts, workspaces, projects } = await prepareWebPermissions(apiBase)
    const { cookie, email, userId } = accounts.cy
    await loginBrowserAccount(page, webBase, email)
    const path = '/workbench/workspaces/' + workspaces.cy + '/workbenches/cy'
    const detail = await permissionApiRequest(apiBase, '/v1' + path + '/projects', { cookie })
    const actor = createHash('sha256').update(userId).digest('hex')
    const base = webBase + '/asset-catalog'
    const query = '?workbench=cy&workspaceId=' + workspaces.cy
    await mountHtml(page, base, { actor, detail: detail.body, projectId: projects.cy.id })
    const endpoint = webBase + '/api' + path + '/asset-catalog/references'
    const { ids, writes, inputs } = await observeWrites(page, endpoint)
    for (const kind of ['html', 'react']) {
      const suffix = kind === 'html' ? '.html' : ''
      await page.goto(base + '/reference' + suffix + query)
      await page.getByRole('link', { name: '批量导入对标资料' }).click()
      await page.waitForURL(
        (url) =>
          url.pathname === '/asset-catalog/reference-batch' + suffix &&
          url.searchParams.get('workspaceId') === workspaces.cy &&
          url.searchParams.get('workbench') === 'cy',
      )
      for (const format of ['csv', 'xlsx', 'json']) await importFile(page, format, ids, writes, kind)
      await verifySaved(apiBase, '/v1' + path + '/asset-catalog', cookie, accounts.ic.cookie, ids)
    }
    const first = inputs[0]
    if (!first) throw new Error('缺少首次登记请求')
    expect(inputs[2]).toEqual(inputs[1])
    await verifyRejected(apiBase, '/v1' + path + '/asset-catalog', cookie, accounts.ic.cookie, first)
    expect(writes).toEqual(Array<string>(13).fill(endpoint))
    expect(services.modelSimulator.operations).toHaveLength(0)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
