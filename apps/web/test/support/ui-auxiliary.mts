import { expect, type Locator, type Page } from '@playwright/test'
import { UI001_READY_REPLY, UI001_UNAVAILABLE_REPLY } from './ui-001-status.mts'

async function capture(page: Page, state: string) {
  const dir = '../../.cache/ux-home-1229/aux/after'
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
  const ledger = page.getByRole('region', { name: '账本明细' })
  await ledger.focus()
  await expect(ledger).toBeFocused()
  await ledger.press('ArrowRight')
  await expect.poll(() => ledger.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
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
  await page.goto(origin + '/register')
  await expect(page.getByTestId('register-closed')).toContainText('公开注册已关闭')
  await expect(page.locator('input,form')).toHaveCount(0)
  await capture(page, 'closed')
  const login = page.getByRole('link', { name: '前往登录' })
  expect.soft((await login.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await enter(login)
  await expect(page).toHaveURL(origin + '/login')
}
