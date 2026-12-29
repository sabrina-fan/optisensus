import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'

let services: WebServices
let owner: SessionAccount
let admin: Awaited<ReturnType<typeof ensurePlatformAdminSession>>
let workspace: string
const canvas = '/ic-001/canvas'
const bundles = '/admin/bundles'
test.use({ reducedMotion: 'reduce', trace: 'off', actionTimeout: 5000 })
test.beforeAll(async () => {
  services = await startWebServices()
  const api = services.apiBase
  admin = await ensurePlatformAdminSession(api)
  owner = await createSessionAccount(api, 'canvas-shell@example.test', '画布账号')
  workspace = await createWorkspace(api, owner.email, '海岸创作')
  await grantEntitlement(api, owner.cookie, workspace, 'ic')
})
test.afterAll(async () => {
  await services?.close()
})
test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

async function open(page: Page, path: string) {
  await blockExternal(page, services.webBase, services.blocked)
  const account = path === canvas ? owner : admin
  await login(page, services.webBase, account.cookie)
  let reads = 0
  page.on('request', (request) => {
    if (request.url() === services.webBase + '/api/workbench') reads++
  })
  await page.goto(services.webBase + path, { waitUntil: 'networkidle' })
  expect(reads).toBe(0)
  return () => reads
}

async function keyboard(page: Page, info: TestInfo, email: string) {
  const chip = page.getByRole('button', { name: /当前登录账号：/u })
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 820, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    const { width } = viewport
    await page.setViewportSize(viewport)
    await page.evaluate(() => document.fonts.ready.then(() => true))
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({ path: info.outputPath(width + '-' + colorScheme + '.png') })
      await expect(chip).toBeInViewport({ ratio: 1 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0)
      await chip.press('Enter')
      await expect(page.getByTestId('workbench-account-email')).toHaveText(email)
      await expect(page.getByTestId('workbench-account-details')).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: info.outputPath(width + '-' + colorScheme + '-open.png') })
      await page.keyboard.press('Escape')
      await expect(chip).toBeFocused()
      await expect(page.getByTestId('workbench-account-details')).toHaveCount(0)
    }
  }
}

function barrier() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function resume(page: Page, persisted: boolean) {
  await page.evaluate((restored) => {
    if (restored) window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    else window.dispatchEvent(new Event('focus'))
  }, persisted)
}

for (const path of [canvas, bundles]) {
  test(path + ' 三宽双主题键盘查看当前账号，切号后关闭旧详情', async ({ page }, info) => {
    const reads = await open(page, path)
    const original = path === canvas ? owner : admin
    await keyboard(page, info, original.email)
    expect(reads()).toBe(0)
    const checked = page.waitForResponse(path === canvas ? '**/workbenches/ic/projects' : '**/api/workbench')
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
    expect((await checked).status()).toBe(200)
    await expect(page.locator('.os-user')).toBeVisible()
    expect(reads()).toBe(1)
    await page.locator('.os-user').press('Enter')
    await login(page, services.webBase, path === canvas ? admin.cookie : owner.cookie)
    await resume(page, true)
    await expect(page.getByTestId('workbench-account-details')).toHaveCount(0)
    await expect(page.locator('.os-user')).toHaveCount(0)
    await expect(page.getByRole('main')).not.toContainText(original.email)
    await page.screenshot({ path: info.outputPath('switched.png') })
    expect(reads()).toBe(2)
  })
  test(path + ' 焦点恢复会话失效时清除旧账号', async ({ page }, info) => {
    const reads = await open(page, path)
    await expect(page.locator('.os-user')).toBeVisible()
    await page.context().clearCookies()
    await resume(page, false)
    await expect(page.locator('.os-user')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('focus.png') })
    expect(reads()).toBe(1)
  })
}

for (const path of [canvas, bundles]) {
  test(path + ' 会话校验断网不保留旧身份', async ({ page }) => {
    const reads = await open(page, path)
    await page.locator('.os-user').press('Enter')
    await page.route('**/api/workbench', (route) => route.abort('failed'), { times: 1 })
    await resume(page, false)
    await expect(page.locator('.os-user')).toHaveCount(0)
    await expect(page.getByTestId('workbench-account-details')).toHaveCount(0)
    expect(reads()).toBe(1)
    const verified = page.waitForResponse(path === canvas ? '**/workbenches/ic/projects' : '**/api/workbench')
    await resume(page, true)
    expect((await verified).status()).toBe(200)
    await expect(page.locator('.os-user')).toBeVisible()
    await page.locator('.os-user').press('Space')
    await expect(page.getByTestId('workbench-account-email')).toHaveText(
      path === canvas ? owner.email : admin.email,
    )
    expect(reads()).toBe(2)
  })
}

for (const path of [canvas, bundles]) {
  test(path + ' 复核中切号时迟到结果不能恢复旧账号', async ({ page }) => {
    const reads = await open(page, path)
    const held = barrier()
    const sent = barrier()
    await page.route(
      '**/api/workbench',
      async (route) => {
        const response = await route.fetch()
        sent.resolve()
        await held.promise
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    await page.locator('.os-user').press('Enter')
    await resume(page, false)
    try {
      await sent.promise
      await expect(page.locator('.os-user')).toBeHidden()
      await expect(page.getByTestId('workbench-account-details')).toBeHidden()
      await login(page, services.webBase, path === canvas ? admin.cookie : owner.cookie)
      await resume(page, true)
    } finally {
      held.resolve()
    }
    await expect(page.locator('main [role=alert]')).toBeVisible()
    await expect(page.locator('.os-user')).toHaveCount(0)
    expect(reads()).toBe(2)
  })
}

test('同一账号失去平台角色后不显示发布内容', async ({ page }) => {
  const reads = await open(page, bundles)
  await expect(page.getByLabel('批次摘要', { exact: true })).toBeVisible()
  await page.route('**/api/workbench', async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as { user: { role: string } }
    expect(body.user.role).toBe('platform_admin')
    body.user.role = 'user'
    await route.fulfill({ response, json: body })
  })
  await resume(page, false)
  await expect(page.locator('.os-user')).toHaveCount(0)
  await expect(page.getByLabel('批次摘要', { exact: true })).toHaveCount(0)
  expect(reads()).toBe(1)
})

test('画布工作台撤权后隐藏账号和画布', async ({ page }) => {
  const reads = await open(page, canvas)
  await page.locator('.os-user').press('Enter')
  await expect(page.getByRole('region', { name: '画布库' })).toBeVisible()
  await revokeEntitlement(services.apiBase, owner.cookie, workspace, 'ic')
  await resume(page, false)
  await expect(page.locator('.os-user')).toHaveCount(0)
  await expect(page.getByTestId('workbench-account-details')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '画布库' })).toHaveCount(0)
  expect(reads()).toBe(1)
})
