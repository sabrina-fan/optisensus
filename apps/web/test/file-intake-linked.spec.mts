import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { bundle } from './business-host-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { assignMemberByEmail, createProject } from './support/permissions-web-api.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { storageCounts } from './support/delivery-web-flow.mts'
import { workbenchProjectsPath } from '../lib/workspace-client.ts'
import { parseAssetList } from '../lib/integration-parsers.ts'
import { readJsonRecord } from '../lib/identity-client.ts'

const file = { name: '海风.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(5100, 5) }
const audio = { name: '录音.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(500, 8) }
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

async function mountHtml(page: Page, origin: string, scope: unknown) {
  const modules = await bundle(['host', 'shared'])
  const html = readFileSync(new URL('../public/asset-catalog/index.html', import.meta.url), 'utf8')
  const prefix = origin + '/asset-catalog/'
  await page.route(prefix + '**', (route) => {
    const name = route.request().url().slice(prefix.length)
    if (name === 'index.html')
      return route.fulfill({
        contentType: 'text/html',
        headers: { 'Cache-Control': 'no-store' },
        body: html.replace(
          />\s*null\s*<\/script>/u,
          () => '>' + JSON.stringify(scope).replaceAll('<', '\\u003c') + '</script>',
        ),
      })
    const body = modules.get('/' + name)
    return body ? route.fulfill({ body, contentType: 'text/javascript' }) : route.fallback()
  })
  await page.goto(prefix + 'index.html')
}

async function saveBatch(page: Page, services: WebServices, base: string) {
  const parts: number[] = []
  const before = storageCounts(services.assets.requests)
  await page.route(/\/v1\/cos\/grants\//u, (route) => {
    const req = route.request()
    if (
      req.method() !== 'PUT' ||
      ![services.platformUrl, services.assets.url].includes(new URL(req.url()).origin)
    )
      return route.fallback()
    const part = Number(new URL(req.url()).searchParams.get('partNumber'))
    parts.push(part)
    if (parts.length === 2) return route.abort()
    return route.fallback()
  })
  await page.locator('.file-intake input[type=file]').setInputFiles([file, audio])
  const row = page.locator('.file-intake li').filter({ hasText: file.name })
  await expect(row).toContainText('中断')
  await expect(page.locator('.file-intake li').filter({ hasText: audio.name })).toContainText('已保存到项目')
  await page.route(
    base + '/uploads/*/complete',
    async (route) => {
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      return route.abort()
    },
    { times: 1 },
  )
  await row.getByRole('button', { name: '重试上传' }).click()
  await expect(row).toContainText('上传中断，请检查网络后重试')
  await row.getByRole('button', { name: '重试上传' }).click()
  await expect(row).toContainText('已保存到项目')
  const after = storageCounts(services.assets.requests)
  expect(parts).toEqual([1, 2, 1, 2])
  expect(after.uploads - before.uploads).toBe(2)
  expect(after.completes - before.completes).toBe(2)
  expect(after.holds - before.holds).toBe(4)
}

async function readProject(page: Page, base: string) {
  const response = await page.request.get(base)
  expect(response.ok()).toBe(true)
  const data = await readJsonRecord(new Response(await response.text()))
  const assets = data && parseAssetList(data)
  expect(assets).toHaveLength(2)
  for (const sample of [file, audio]) {
    const asset = assets?.find((item) => item.name === sample.name)
    expect(asset?.currentVersion?.sha256).toBe(digest(sample.buffer))
  }
  return assets?.find((item) => item.name === file.name)?.currentVersion?.versionId
}

async function personal(page: Page, list: string, version: string, name: string) {
  const row = page.locator('.file-intake li').filter({ hasText: name })
  await row.getByRole('button', { name: '加入个人库' }).click()
  await expect(row).toContainText('已加入个人库')
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  const response = await page.request.get(list)
  const body = await readJsonRecord(new Response(await response.text()))
  expect(body?.entries).toContainEqual(expect.objectContaining({ title: name, version, managed: true }))
}

async function viewer(page: Page, services: WebServices, workspaceId: string, email: string, base: string) {
  await assignMemberByEmail(services.apiBase, workspaceId, email, 'viewer')
  await page.context().clearCookies()
  await loginBrowserAccount(page, services.webBase, email)
  await page.goto(services.webBase + '/asset-catalog?workbench=cy&workspaceId=' + workspaceId)
  await expect(page.locator('main.catalog')).toBeVisible()
  await expect(page.locator('.file-intake')).toHaveCount(0)
  const before = storageCounts(services.assets.requests)
  const denied = await page.request.post(base + '/uploads', {
    data: { fileName: file.name, contentType: file.mimeType, byteSize: file.buffer.length },
  })
  expect(denied.status()).toBe(403)
  expect(storageCounts(services.assets.requests)).toEqual(before)
}

async function replayPersonal(page: Page, services: WebServices, list: string) {
  const { assets } = services
  const before = storageCounts(assets.requests)
  await page.route(
    list + '**',
    async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const result = await route.fetch()
      expect(result.ok()).toBe(true)
      return route.abort()
    },
    { times: 1 },
  )
  const row = page.locator('.file-intake li').filter({ hasText: file.name })
  await row.getByRole('button', { name: '加入个人库' }).click()
  await expect(row).not.toContainText('已加入个人库')
  await row.getByRole('button', { name: '重试入库' }).click({ timeout: 8000 })
  await expect(row).toContainText('已加入个人库')
  await expect(page.getByRole('button', { name: file.name, exact: true })).toHaveCount(1)
  expect(storageCounts(assets.requests).uploads).toBe(before.uploads)
  await page.locator('.file-intake').screenshot({ path: '../../.cache/intake/linked-html.png' })
}

async function reactUpload(page: Page, base: string, list: string, version: string) {
  const photo = {
    name: '山色.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  }
  await page.locator('.file-intake input[type=file]').setInputFiles(photo)
  await expect(page.locator('.file-intake')).toContainText('已保存到项目')
  const response = await page.request.get(base)
  const data = await readJsonRecord(new Response(await response.text()))
  const saved = data && parseAssetList(data)?.find((item) => item.name === photo.name)?.currentVersion
  if (!saved) throw new Error('缺少图片项目版本')
  expect(saved.sha256).toBe(digest(photo.buffer))
  await personal(page, list, saved.versionId, photo.name)
  await page.locator('main.catalog').screenshot({ path: '../../.cache/intake/linked-react.png' })
  await page.getByLabel('来源项目', { exact: true }).selectOption({ label: '独立项目' })
  await expect(page.locator('.file-intake li')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: photo.name, exact: true })).toBeVisible()
  const catalog = await readJsonRecord(new Response(await (await page.request.get(list)).text()))
  expect(catalog?.entries).toHaveLength(2)
  expect(catalog?.entries).toContainEqual(expect.objectContaining({ title: file.name, version }))
}

test('SH-FILE-INTAKE 同源 HTML 先验上传，再从正式目录核对项目版本与个人库', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { apiBase, webBase, assets, blocked } = services
    await page.context().grantPermissions(['local-network-access'], { origin: webBase })
    await blockExternal(page, webBase, blocked, [assets.url, services.platformUrl])
    const { accounts, workspaces, projects } = await prepareWebPermissions(apiBase)
    const workspaceId = workspaces.multi
    const projectId = projects.multiCy.id
    const other = await createProject(apiBase, accounts.multi.cookie, workspaceId, 'cy', '独立项目')
    await loginBrowserAccount(page, webBase, accounts.multi.email)
    const path = webBase + workbenchProjectsPath(workspaceId, 'cy')
    const base = path + '/' + projectId + '/assets'
    const detail: unknown = await (await page.request.get(path)).json()
    await mountHtml(page, webBase, { detail, projectId, actor: digest(accounts.multi.userId) })
    await expect(page.getByRole('button', { name: '选择文件' })).toBeVisible()
    await saveBatch(page, services, base)
    const version = await readProject(page, base)
    if (!version) throw new Error('缺少项目版本')
    const list = path.slice(0, -'/projects'.length) + '/asset-catalog'
    await replayPersonal(page, services, list)
    const source = page.getByLabel('来源项目', { exact: true })
    await source.selectOption(other.id)
    await expect(page.locator('.file-intake li')).toHaveCount(0)
    await page.goto(webBase + '/asset-catalog?workbench=cy&workspaceId=' + workspaceId)
    await expect(page.getByRole('button', { name: '选择文件' })).toBeVisible()
    await source.selectOption(projectId)
    await page.getByRole('button', { name: '查看项目素材' }).click()
    await expect(page.getByLabel('项目素材', { exact: true })).toContainText(file.name)
    expect(await readProject(page, base)).toBe(version)
    await expect(page.getByRole('button', { name: file.name, exact: true })).toHaveCount(1)
    await reactUpload(page, base, list, version)
    await viewer(page, services, workspaceId, accounts.invitee.email, base)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
