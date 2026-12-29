import { expect, type Locator, type Page } from '@playwright/test'
import { UI001_READY_REPLY, UI001_UNAVAILABLE_REPLY } from './ui-001-status.mts'

async function capture(page: Page, state: string) {
  const dir = process.env.UI_AUX_EVIDENCE ?? '../../.cache/ux-home-1229/aux/after'
  await page.evaluate(() => window.scrollTo(0, 0))
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth), state)
        .toBeLessThanOrEqual(width)
      await page.screenshot({
        path: dir + '/' + state + '-' + width + '-' + colorScheme + '.png',
        fullPage: true,
      })
    }
  }
}

async function enter(control: Locator) {
  await control.focus()
  await expect(control).toBeFocused()
  await control.press('Enter')
}

export async function auditAuxiliaryPages(page: Page, result: Locator, url: string) {
  const origin = new URL(page.url()).origin
  await capture(page, 'integration')
  const version = page.getByTestId('integration-version-v1')
  expect.soft(await version.textContent()).toContain('a'.repeat(64))
  await expect(page.getByTestId('integration-reconcile')).toBeInViewport()
  await expect(page.getByTestId('integration-identity')).toHaveAttribute('data-user-id', /.+/)
  let unavailable = true
  await page.route(url, (route) =>
    unavailable ? route.fulfill({ status: 503, json: { message: '账本暂不可读' } }) : route.continue(),
  )
  await enter(page.getByTestId('integration-reconcile'))
  await expect(result).toHaveAttribute('data-status', 'succeeded')
  const retry = page.getByRole('button', { name: '重查账本' })
  await expect(retry).toBeEnabled()
  await expect(page.getByTestId('integration-error')).toContainText('账本暂不可读')
  await capture(page, 'ledger-error')
  unavailable = false
  await enter(retry)
  await expect(result).toHaveAttribute('data-ledger-count', '4')
  await capture(page, 'settled')
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith(origin + '/api/workbench/')) requests.push(request.url())
  })
  await auditVersion(page, version)
  await auditDetails(page, result)
  expect(requests).toEqual([])
  const ledger = page.getByRole('region', { name: '账本明细' })
  await ledger.focus()
  await expect(ledger).toBeFocused()
  await ledger.press('ArrowRight')
  await expect.poll(() => ledger.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  const entry = page.url()
  await invalidTargets(page, requests)
  await unavailableAssets(page, entry)
  await page.context().clearCookies()
  await page.goto(origin + '/workbench/integration')
  await expect(page).toHaveURL(origin + '/login')
  await publicPages(page, origin)
}

async function publicPages(page: Page, origin: string) {
  let calls = 0
  await page.route('**/api/status', (route) =>
    route.fulfill(calls++ === 0 ? UI001_UNAVAILABLE_REPLY : UI001_READY_REPLY),
  )
  await page.goto(origin)
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'unavailable')
  await capture(page, 'service-error')
  await enter(page.getByTestId('retry-button'))
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'ready')
  await capture(page, 'ready')
  const trace = page.getByTestId('trace-id')
  expect.soft(await trace.isVisible()).toBe(false)
  const details = page.getByText('技术详情', { exact: true })
  await expect(details).toHaveCount(1)
  await enter(details)
  await expect(trace).toBeVisible()
  await capture(page, 'trace')
  await details.press('Space')
  await expect(details).toBeFocused()
  expect(calls).toBe(2)
  await page.goto(origin + '/ui-states?state=error')
  await expect(page.getByTestId('state-error')).toHaveAttribute('role', 'alert')
  await capture(page, 'error')
  await enter(page.getByRole('link', { name: '重试加载' }))
  await expect(page.getByTestId('state-loading')).toHaveAttribute('aria-busy', 'true')
  const navigation = page.getByRole('navigation', { name: '预览状态' })
  await expect(navigation.getByRole('link')).toHaveCount(7)
  const task = navigation.getByRole('link', { name: '任务进行中' })
  await enter(task)
  await expect(task).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2')
  await capture(page, 'progress')
  for (const state of ['empty', 'forbidden', 'session-expired', 'offline-recovery']) {
    await page.goto(origin + '/ui-states?state=' + state)
    await expect(page.getByTestId('state-' + state)).toBeInViewport()
    await expect(navigation.locator('[aria-current=page]')).toHaveAttribute(
      'href',
      '/ui-states?state=' + state,
    )
    await capture(page, state)
  }
  expect(calls).toBe(2)
  await page.goto(origin + '/register')
  await expect(page.getByTestId('register-closed')).toContainText('公开注册已关闭')
  await expect(page.locator('input,form')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '前往登录' })).toBeInViewport()
  await capture(page, 'closed')
  const login = page.getByRole('link', { name: '前往登录' })
  expect.soft((await login.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await enter(login)
  await expect(page).toHaveURL(origin + '/login')
}

async function auditDetails(page: Page, result: Locator) {
  const taskId = await result.getAttribute('data-task-id')
  const summary = page.locator('summary').filter({ hasText: '技术详情' })
  await expect(page.getByTestId('integration-task-id')).toBeHidden()
  await expect(page.getByTestId('integration-accounts')).toBeHidden()
  expect.soft(await page.getByTestId('integration-accounts').count()).toBe(0)
  await expect(page.getByText(/sha256/i)).toBeHidden()
  await expect(page.getByTestId('integration-ledger-table')).toBeInViewport()
  await expect(page.getByText('0.000360 元', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await enter(summary)
  await expect(page.getByTestId('integration-task-id')).toBeVisible()
  await expect(page.getByTestId('integration-reservations')).toBeVisible()
  await expect(page.getByText(/sha256/i)).toBeVisible()
  await capture(page, 'details')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value
        },
      },
    })
  })
  const copy = page.getByRole('button', { name: '复制技术详情' })
  await page.keyboard.press('Tab')
  await expect(copy).toBeFocused()
  await copy.press('Enter')
  await expect(page.getByText('已复制技术详情')).toBeVisible()
  const copied = await page.locator('body').getAttribute('data-copied')
  expect(copied).toContain(taskId)
  expect(copied).toContain('a'.repeat(64))
  expect(copied).toContain('0.000360')
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('denied'))
  })
  await copy.press('Enter')
  await expect(page.getByText(/无法访问剪贴板/)).toBeVisible()
  await page.keyboard.press('Shift+Tab')
  await expect(summary).toBeFocused()
  await summary.press('Space')
  await expect(page.getByTestId('integration-task-id')).toBeHidden()
  await expect(summary).toBeFocused()
}

async function invalidTargets(page: Page, requests: string[]) {
  const valid = page.url()
  for (const query of [
    'projectId=missing',
    'workbench=invalid',
    'workspaceId=missing',
    'projectId=',
    'projectId=a&projectId=b',
  ]) {
    const target = new URL(valid)
    if (query.startsWith('workspaceId')) target.searchParams.delete('workspaceId')
    await page.goto(target.href + (target.search ? '&' : '?') + query)
    await expect(page.getByTestId('integration-page')).toBeVisible()
    expect.soft(await page.getByTestId('integration-page').getAttribute('data-state'), query).toBe('empty')
    expect.soft(await page.getByTestId('integration-create-task').count(), query).toBe(0)
  }
  await expect(page.getByTestId('integration-empty').getByRole('link')).toHaveAttribute('href', '/workbench')
  await capture(page, 'missing')
  expect(requests).toEqual([])
}

async function auditVersion(page: Page, version: Locator) {
  const toggle = version.locator('summary')
  await expect(version.locator('code')).toBeHidden()
  await enter(toggle)
  await expect(version.locator('code')).toHaveText('a'.repeat(64))
  await expect(version.locator('code')).toBeVisible()
  await capture(page, 'version')
  await toggle.press('Space')
  await expect(toggle).toBeFocused()
  const totals = page.getByTestId('budget-unit-total')
  await expect(totals).toHaveCount(2)
  await expect(totals.getByTestId('integration-total-cny-settled')).toHaveText('0.000360 元')
}

async function unavailableAssets(page: Page, entry: string) {
  let reads = 0
  await page.route('**/projects/*/assets', (route) =>
    route.fulfill(
      reads++ === 0
        ? { json: { status: 'ok', assets: [] } }
        : { status: 503, json: { message: '样片暂不可用' } },
    ),
  )
  for (const state of ['empty', 'error']) {
    await page.goto(entry)
    await expect(page.getByTestId('integration-asset-' + state)).toBeVisible()
    await expect(page.getByTestId('integration-create-task')).toBeDisabled()
    await expect(page.getByTestId('integration-reconcile')).toBeDisabled()
    await capture(page, 'asset-' + state)
  }
  expect(reads).toBe(2)
}
