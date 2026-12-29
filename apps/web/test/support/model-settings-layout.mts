import { migrate } from './sh-roles-migration.mts'
import type { ModelWebServices } from './sh-004-models-web-services.mts'
import { blockExternal } from './identity-web-support.mts'
import { loginAs, recordTraffic, openModelSettingsDirect } from './sh-004-models-web-flow.mts'
import { expect, type Page, type TestInfo } from '@playwright/test'

async function capture(page: Page, info: TestInfo, width: number) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await page.evaluate(async () => {
      window.scrollTo(0, 0)
      await document.fonts.ready
      await new Promise((r) => requestAnimationFrame(r))
    })
    await page.screenshot({
      path: info.outputPath('settings-' + width + '-' + colorScheme + '.png'),
      animations: 'disabled',
      fullPage: true,
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    expect(
      await page.getByRole('region', { name: '模型设置' }).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0)
  }
}

export async function verifySettingsLayout(page: Page, info: TestInfo) {
  const main = page.getByRole('region', { name: '模型设置', exact: true })
  const radio = page.getByTestId('model-profile-radio-token-limit-chat')
  const input = page.getByTestId('model-invocation-input')
  const detail = page.getByRole('region', { name: '调用详情' })
  const draft = '{"prompt":"保留输入，不提交"}'
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(main.getByTestId('model-member-panel')).toBeVisible()
  await expect(page.getByTestId('model-invocation-form')).toHaveCount(0)
  await radio.press('Space')
  await expect(radio).toBeChecked()
  await expect(detail).toBeVisible()
  await input.fill(draft)
  await input.press('Escape')
  const toggle = page.getByRole('button', { name: '调用详情' })
  await expect(toggle).toBeFocused()
  await expect(input).toBeHidden()
  await toggle.press('Enter')
  await expect(input).toHaveValue(draft)
  const original = await input.elementHandle()
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await expect(detail).toBeVisible()
    await expect(input).toHaveValue(draft)
    expect(await original?.evaluate((el) => el.isConnected)).toBe(true)
    await expect(page.getByTestId('model-selection-row')).toContainText('"max_tokens":768')
    await expect(page.getByTestId('model-profile-radio-revoked-model')).toBeDisabled()
    await capture(page, info, width)
    await expect(page.getByRole('button', { name: '保存系统提示词' })).toBeInViewport({ ratio: 1 })
    if (width === 1440) {
      expect((await detail.boundingBox())!.x).toBeGreaterThan((await main.boundingBox())!.x)
    }
  }
}

export async function verifyReadOnlyRetry(page: Page, services: ModelWebServices) {
  const { set } = await migrate(services)
  await set('ic', 'viewer')
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginAs(page, services, services.memberEmail)
  const traffic = recordTraffic(page)
  await page.route(
    '**/models/capabilities',
    (route) => route.fulfill({ status: 503, json: { message: '本机模拟读取失败' } }),
    { times: 1 },
  )
  await openModelSettingsDirect(page, services, 'ic', 'viewer')
  await expect(page.getByTestId('model-settings-error')).toBeVisible()
  await page.getByTestId('model-settings-refresh').press('Enter')
  await expect(page.getByTestId('model-settings-error')).toHaveCount(0)
  await expect(page.getByTestId('model-selection-panel')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '保存系统提示词' })).toHaveCount(0)
  await expect(page.getByLabel('工作流助手', { exact: true })).not.toBeEditable()
  await page.getByTestId('model-profile-radio-token-limit-chat').press('Space')
  await expect(page.getByTestId('model-invocation-submit')).toBeDisabled()
  await expect(page.getByTestId('model-invocation-input')).toBeDisabled()
  await set('ic', null)
  await page.reload()
  await expect(page.getByTestId('model-settings-denied')).toBeVisible()
  await expect(page.getByTestId('model-invocation-form')).toHaveCount(0)
  expect(traffic.requests.filter((r) => r.url.endsWith('/models/capabilities'))).toHaveLength(2)
  expect(traffic.requests.filter((r) => r.method !== 'GET')).toEqual([])
  expect(blocked).toEqual([])
}
