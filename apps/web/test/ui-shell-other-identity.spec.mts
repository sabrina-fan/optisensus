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
  const account = path === bundles ? admin : owner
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

for (const path of [canvas, bundles, '/workbench']) {
  test(path + ' 复核中切号时迟到结果不能恢复旧账号', async ({ page }) => {
    const reads = await open(page, path)
    const held = barrier()
    const sent = barrier()
    // 同一个处理器接住前后两次请求，避免解除一次性路由时与外联拦截器争用第二次请求。
    let first = true
    await page.context().route(services.webBase + '/api/workbench', async (route) => {
      if (!first) return route.continue()
      first = false
      const response = await route.fetch()
      sent.resolve()
      await held.promise
      await route.fulfill({ response })
    })
    await page.locator('.os-user').press('Enter')
    await resume(page, false)
    try {
      await sent.promise
      await expect(page.locator('.os-user')).toBeHidden()
      await expect(page.getByTestId('workbench-account-details')).toBeHidden()
      await login(page, services.webBase, path === bundles ? owner.cookie : admin.cookie)
      await resume(page, true)
      await resume(page, false)
    } finally {
      held.resolve()
    }
    if (path === '/workbench') {
      await page.locator('.os-user').press('Enter')
      await expect(page.getByTestId('workbench-account-email')).toHaveText(admin.email)
    } else {
      await expect(page.locator('main [role=alert]')).toBeVisible()
      await expect(page.locator('.os-user')).toHaveCount(0)
    }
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

for (const path of [canvas, bundles]) {
  test(path + ' 慢复核保留输入和焦点，仅隐藏身份', async ({ page }, info) => {
    await page.addInitScript(() => {
      Reflect.set(window, '__initialBrowserFetch', window.fetch)
    })
    const reads = await open(page, path)
    expect(await page.evaluate(() => window.fetch === Reflect.get(window, '__initialBrowserFetch'))).toBe(
      true,
    )
    if (path === canvas) {
      await page.getByRole('button', { name: '新建空白画布' }).click()
      await page.getByRole('button', { name: '添加文本', exact: true }).click()
      await page.getByTestId('board-node').press('Enter')
    }
    const field = page.getByLabel(path === canvas ? '节点名称' : '批次摘要', { exact: true })
    const draft = path === canvas ? '海岸未保存草稿' : 'a'.repeat(64)
    await field.fill(draft)
    const writes: string[] = []
    page.on('request', (request) => {
      if (request.method() !== 'GET') writes.push(request.method())
    })
    const held = barrier()
    await page.route(
      '**/api/workbench',
      async (route) => {
        await held.promise
        await route.continue()
      },
      { times: 1 },
    )
    const started = page.waitForRequest('**/api/workbench', { timeout: 5000 })
    await resume(page, false)
    try {
      await started
      await expect(page.locator('.os-user')).toBeHidden()
      await page.screenshot({ path: info.outputPath('pending.png') })
      await expect(field).toBeVisible({ timeout: 1000 })
      await expect(field).toBeFocused()
    } finally {
      held.resolve()
    }
    await expect(page.locator('.os-user')).toBeVisible()
    await expect(field).toBeFocused()
    expect(reads()).toBe(1)
    if (path === canvas) {
      await page.route('**/api/workbench', (route) => route.abort('failed'), { times: 1 })
      await resume(page, false)
      await expect(page.locator('main [role=alert]')).toContainText('暂时无法核对')
      await expect(field).toBeHidden()
      await resume(page, true)
      await expect(field).toBeVisible()
      await expect(field).toBeFocused()
      expect(reads()).toBe(3)
    }
    await expect(field).toHaveValue(draft)
    expect(writes).toEqual([])
    await page.screenshot({ path: info.outputPath('restored.png') })
  })
}

test('拖动节点中回焦复核不重置落点或键盘焦点', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const reads = await open(page, canvas)
  await page.getByRole('button', { name: '新建空白画布' }).click()
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  const node = page.getByTestId('board-node')
  await expect(node).toBeFocused()
  const start = (await node.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 24, y + 12, { steps: 4 })
  const verified = page.waitForResponse('**/workbenches/ic/projects', { timeout: 5000 })
  await resume(page, false)
  expect((await verified).status()).toBe(200)
  await expect(page.locator('.os-user')).toBeVisible()
  await page.mouse.move(x + 64, y + 32, { steps: 6 })
  await page.mouse.up()
  await expect(node).toBeFocused()
  const end = (await node.boundingBox())!
  expect(end.x - start.x).toBeCloseTo(64, 0)
  expect(end.y - start.y).toBeCloseTo(32, 0)
  await page.keyboard.press('Control+z')
  await expect(node).toBeFocused()
  expect((await node.boundingBox())!.x).toBeCloseTo(start.x, 0)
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
