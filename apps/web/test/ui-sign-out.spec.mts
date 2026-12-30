import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

const email = 'sign-out@example.test'
const endpoint = '**/api/auth/sign-out'
let services: WebServices
let workspace: string

test.beforeAll(async () => {
  services = await startWebServices()
  const api = services.apiBase
  const owner = await createSessionAccount(api, email, '画布创作者')
  workspace = await createWorkspace(api, email, '海岸工作空间')
  await grantEntitlement(api, owner.cookie, workspace, 'ic')
})

test.afterAll(async () => {
  if (!services) return
  const { webBase, apiBase, platformUrl } = services
  await services.close()
  for (const base of [webBase, apiBase, platformUrl]) {
    const probe = fetch(base + '/health', {
      signal: AbortSignal.timeout(1500),
      headers: { Connection: 'close' },
    })
    await expect(probe).rejects.toMatchObject({ cause: { code: 'ECONNREFUSED' } })
  }
})

test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  page.on('pageerror', (error) => {
    throw error
  })
  await loginBrowserAccount(page, services.webBase, email)
})

test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

function logout(page: Page) {
  return page.getByTestId('sign-out-button')
}

async function retry(page: Page) {
  const response = page.waitForResponse(endpoint, { timeout: 10000 })
  await logout(page).click()
  expect((await response).status()).toBe(200)
  await expect(page).toHaveURL(services.webBase + '/login')
  await page.goto(services.webBase + '/workbench')
  await expect(page).toHaveURL(services.webBase + '/login')
}

test('UI-003 首页退出失败保留会话、允许重试，等待期间不可重复提交', async ({ page }) => {
  const requests: string[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(endpoint, async (route) => {
    requests.push(route.request().method())
    await held
    await route.fulfill({ status: 503 })
  })
  const started = page.waitForRequest(endpoint, { timeout: 10000 })
  try {
    await logout(page).click()
    await started
    await expect(logout(page)).toBeDisabled()
    await logout(page).evaluate((button) => {
      if (!(button instanceof HTMLButtonElement)) throw new Error('退出操作缺少按钮')
      button.click()
      button.click()
    })
    await page.getByRole('button', { name: '新建图片工作流' }).click()
    await page.getByLabel('项目名称').fill('待提交的海岸影像')
  } finally {
    release()
  }
  await expect(logout(page)).toBeEnabled()
  expect(requests).toEqual(['POST'])
  await expect(page).toHaveURL(services.webBase + '/workbench')
  await expect(page.getByLabel('项目名称')).toHaveValue('待提交的海岸影像')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alert').filter({ hasText: '退出登录失败' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('home-retry.png') })
  await page.unroute(endpoint)
  await retry(page)
})

async function openCanvas(page: Page) {
  const listed = page.waitForResponse('**/api/ic/canvas/' + workspace + '/canvases', { timeout: 10000 })
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + workspace)
  expect((await listed).status()).toBe(200)
  await page.getByRole('button', { name: '新建空白画布' }).click()
  await expect(page.getByTestId('board')).toBeVisible()
}

test('UI-004 脏画布取消退出不发请求，确认后断网仍留在原画布并可重试', async ({ page }) => {
  await openCanvas(page)
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  await expect(page.getByText(/有未保存的修改/)).toBeVisible()
  const current = page.url()
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/auth/sign-out')) requests.push(r.method())
  })
  const confirmations: string[] = []
  page.on('dialog', async (dialog) => {
    confirmations.push(dialog.message())
    if (confirmations.length === 1) await dialog.dismiss()
    else await dialog.accept()
  })
  await page.route(endpoint, (route) => route.abort('internetdisconnected'), { times: 1 })
  await logout(page).click()
  expect(confirmations).toHaveLength(1)
  expect(requests).toEqual([])
  await logout(page).press('Enter')
  await expect(page.getByRole('alert').filter({ hasText: '网络' })).toBeVisible()
  expect(requests).toEqual(['POST'])
  await expect(page).toHaveURL(current)
  await expect(page.getByTestId('board-node')).toHaveCount(1)
  await expect(page.getByText(/有未保存的修改/)).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('canvas-retry.png') })
  await retry(page)
  expect(confirmations).toHaveLength(3)
  expect(confirmations.every((message) => message.includes('未保存'))).toBe(true)
  expect(requests).toEqual(['POST', 'POST'])
})

for (const surface of ['首页', '画布']) {
  test('UI-003 ' + surface + ' 会话过期时明确提示重新登录', async ({ page }) => {
    if (surface === '画布') await openCanvas(page)
    // 把会话过期固定在退出请求上，避免首页的身份复核先卸载退出按钮。
    await page.route(endpoint, async (route) => {
      await page.context().clearCookies()
      await route.fulfill({ status: 401 })
    })
    const expired = page.waitForResponse(endpoint)
    await logout(page).click()
    expect((await expired).status()).toBe(401)
    expect((await expired).request().method()).toBe('POST')
    await expect(page).toHaveURL(services.webBase + '/login?reason=session-expired')
    await expect(page.getByTestId('session-expired-notice')).toContainText('会话已过期')
  })
}

test('UI-003 未确认成功的响应不能当作退出完成', async ({ page }) => {
  await page.route(endpoint, (route) => route.fulfill({ status: 200, json: { success: false } }), {
    times: 1,
  })
  await logout(page).click()
  await expect(page.getByRole('alert').filter({ hasText: '退出登录失败' })).toBeVisible()
  await expect(page.getByTestId('workbench-user')).toContainText(email)
  await retry(page)
})
