import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { bundle, context, serve } from './business-host-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'

const entry = {
  id: 'legacy_sample',
  source: 'ic',
  title: '雨后的石板路',
  kind: 'text',
  content: '巷口的灯映在水洼里。',
  tags: ['夜景'],
  category: '镜头笔记',
  version: null,
}
const path = '/api/workbench/workspaces/w/workbenches/cy/asset-catalog'
test('SH-LIB-FOUNDATION HTML 目录失败重试、查详情及切号清屏', async ({ page }) => {
  const html = readFileSync(new URL('../public/asset-catalog/index.html', import.meta.url), 'utf8')
  const scripts = await bundle(['host', 'shared'])
  const state = await serve(page, scripts)
  const calls: string[] = []
  await page.route('http://127.0.0.1' + path + '**', (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    calls.push(request.method() + ' ' + pathname)
    if (calls.length === 1) return route.fulfill({ status: 503, json: { message: '目录暂不可用' } })
    return route.fulfill({
      json:
        pathname === path
          ? {
              status: 'ok',
              entries: [entry],
              preflight: { entries: 1, versions: 0, holds: 0, unresolved: 0 },
            }
          : { status: 'ok', entry },
    })
  })
  await page.route('http://127.0.0.1/file-intake/intake.css', (r) =>
    r.fulfill({
      contentType: 'text/css',
      body: readFileSync(new URL('../public/file-intake/intake.css', import.meta.url), 'utf8'),
    }),
  )
  await page.route('http://127.0.0.1/catalog.css', (r) =>
    r.fulfill({
      contentType: 'text/css',
      body: readFileSync(new URL('../public/asset-catalog/catalog.css', import.meta.url), 'utf8'),
    }),
  )
  await page.route('http://127.0.0.1/index.html', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: html.replace(/>\s*null\s*<\/script>/u, '>' + JSON.stringify(context('cy')) + '</script>'),
    }),
  )
  await page.goto('http://127.0.0.1/index.html')
  await page.getByRole('button', { name: '重试' }).click({ timeout: 5000 })
  await page.getByRole('button', { name: entry.title }).click()
  await expect(page.getByText(entry.content)).toBeVisible()
  expect(calls).toEqual(['GET ' + path, 'GET ' + path, 'GET ' + path + '/' + entry.id])
  await page.screenshot({ path: '../../.cache/asset-catalog/html.png' })
  state.id = 'other'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText(entry.title)).toHaveCount(0)
  await expect(page.getByText(/重新打开/)).toBeVisible()
  expect(state.blocked).toEqual([])
})

test('SH-LIB-FOUNDATION React 跨台读取个人条目，失败恢复和重开', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = services
    await blockExternal(page, webBase, blocked, [])
    const { accounts, workspaces, projects } = await prepareWebPermissions(apiBase)
    const workspaceId = workspaces.multi
    const base = '/workspaces/' + workspaceId + '/workbenches/'
    const created = await permissionApiRequest(
      apiBase,
      '/v1/workbench' + base + 'ic/personal-assets/entries',
      {
        method: 'POST',
        cookie: accounts.multi.cookie,
        body: {
          kind: entry.kind,
          title: entry.title,
          content: entry.content,
          tags: entry.tags,
          category: entry.category,
        },
      },
    )
    expect(created.status, created.text).toBe(201)
    await loginBrowserAccount(page, webBase, accounts.multi.email)
    const listUrl = webBase + '/api/workbench' + base + 'cy/asset-catalog'
    const detail = await permissionApiRequest(apiBase, '/v1/workbench' + base + 'cy/projects', {
      method: 'GET',
      cookie: accounts.multi.cookie,
    })
    expect(detail.status).toBe(200)
    const scope = {
      actor: createHash('sha256').update(accounts.multi.userId).digest('hex'),
      detail: detail.body,
      projectId: projects.multiCy.id,
    }
    const { calls, pair } = await checkLinkedHtml(page, webBase, scope, listUrl)
    await page.route(listUrl, (r) => r.fulfill({ status: 503, json: { message: '目录暂不可用' } }), {
      times: 1,
    })
    await page.goto(webBase + '/asset-catalog?workbench=cy&workspaceId=' + workspaceId)
    await page.getByRole('button', { name: '重试', exact: true }).click()
    for (const step of ['open', 'reload']) {
      if (step === 'reload') await page.reload()
      await page.getByRole('button', { name: entry.title }).click()
      await expect(page.getByText(entry.content)).toBeVisible()
    }
    expect(calls).toEqual([...pair, 'GET ' + listUrl, ...pair, ...pair])
    await page.screenshot({ path: '../../.cache/asset-catalog/react.png' })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function checkLinkedHtml(page: Page, webBase: string, scope: unknown, listUrl: string) {
  const address = await linkedPage(page, webBase, scope)
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith(listUrl)) calls.push(request.method() + ' ' + request.url())
  })
  await page.goto(address)
  await page.getByRole('button', { name: entry.title }).click({ timeout: 15000 })
  await expect(page.getByText(entry.content)).toBeVisible()
  await page.screenshot({ path: '../../.cache/asset-catalog/linked-html.png' })
  const pair = [...calls]
  expect(pair).toHaveLength(2)
  return { calls, pair }
}

import { uploadCyAsset } from './support/editor-web-infra.mts'
import { createProject } from './support/permissions-web-api.mts'
async function privateFlow(page: Page, target: string) {
  await page.getByRole('button', { name: '查看项目素材' }).click({ timeout: 8000 })
  await page.getByLabel('项目素材', { exact: true }).selectOption({ label: '海边' })
  await page.getByLabel('素材分类').fill('海报')
  await page.getByRole('button', { name: '另存到个人库' }).click()
  await expect(page.getByRole('button', { name: '海边', exact: true })).toBeVisible()
  await page.reload()
  await page.getByLabel('搜索素材').fill('不存在')
  await expect(page.getByRole('button', { name: '海边', exact: true })).toHaveCount(0)
  await page.getByLabel('搜索素材').fill('海')
  await page.getByRole('button', { name: '海边', exact: true }).click()
  await page.getByLabel('目标项目').selectOption(target)
  await page.getByRole('button', { name: '选用固定版本' }).click()
  await expect(page.getByText('已加入目标项目')).toBeVisible()
  await page.screenshot({
    path:
      '../../.cache/asset-catalog/private-' + (page.url().includes('index.html') ? 'html' : 'react') + '.png',
  })
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '移出个人库' }).click()
  await expect(page.getByText('已移出个人库')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/个人库暂无素材/)).toBeVisible()
}
test('SH-LIB-PRIVATE 两端主动保存、重开、搜索、选用和移除', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { apiBase, webBase, blocked } = services
    await blockExternal(page, webBase, blocked, [])
    const { accounts, workspaces, projects } = await prepareWebPermissions(apiBase)
    const { cookie, userId, email } = accounts.cy
    const workspaceId = workspaces.cy
    const target = await createProject(apiBase, cookie, workspaceId, 'cy', '目标画册')
    const asset = await uploadCyAsset(apiBase, cookie, workspaceId, projects.cy.id, {
      bytes: Buffer.from('89504e470d0a1a0a' + '07'.repeat(88), 'hex'),
      fileName: 'sample.png',
      name: '海边',
      category: 'image',
      purpose: 'source',
      contentType: 'image/png',
    })
    await loginBrowserAccount(page, webBase, email)
    const base = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/cy/projects'
    const detail = await permissionApiRequest(apiBase, base, { method: 'GET', cookie })
    const actor = createHash('sha256').update(userId).digest('hex')
    const address = await linkedPage(page, webBase, { actor, detail: detail.body, projectId: projects.cy.id })
    for (const link of [address, webBase + '/asset-catalog?workbench=cy&workspaceId=' + workspaceId]) {
      await page.goto(link)
      await page.getByLabel('来源项目').selectOption(projects.cy.id, { timeout: 6000 })
      await privateFlow(page, target.id)
      const result = await permissionApiRequest(apiBase, base + '/' + target.id + '/assets', {
        method: 'GET',
        cookie,
      })
      expect(result.text).toContain(asset.sha256)
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function linkedPage(page: Page, webBase: string, scope: unknown) {
  const scripts = await bundle(['host', 'shared'])
  const html = readFileSync(new URL('../public/asset-catalog/index.html', import.meta.url), 'utf8')
  const address = webBase + '/asset-catalog/index.html'
  await page.route(webBase + '/asset-catalog/**', (route) => {
    const url = route.request().url()
    if (url === address)
      return route.fulfill({
        contentType: 'text/html',
        headers: { 'Cache-Control': 'no-store' },
        body: html.replace(
          />\s*null\s*<\/script>/u,
          () => '>' + JSON.stringify(scope).replaceAll('<', '\\u003c') + '</script>',
        ),
      })
    const script = scripts.get(url.slice((webBase + '/asset-catalog').length))
    return script ? route.fulfill({ contentType: 'text/javascript', body: script }) : route.fallback()
  })
  return address
}
