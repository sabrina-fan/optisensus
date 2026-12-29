import { expect, test } from '@playwright/test'
import {
  blockLocal,
  expectNoNewModelRequests,
  loginImageUser,
  recordGenerationTraffic,
} from './support/ic-007-image-flow.mts'
import {
  captureImageScreenshot,
  setupImageCreationRuntime,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'
import { revokeEntitlement } from './support/permissions-web-api.mts'

let runtime: ImageCreationRuntime

test.beforeAll(async () => {
  runtime = await setupImageCreationRuntime()
})

test.afterAll(() => runtime?.close())

test('IC 权限撤销后图片创作页拒绝访问，不改写项目且不请求模型', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  await loginImageUser(page, runtime)
  await revokeEntitlement(runtime.services.apiBase, runtime.owner.cookie, runtime.workspaceId, 'ic')
  const traffic = recordGenerationTraffic(page)
  const requestsBefore = runtime.services.modelSimulator.requests.length
  const operationsBefore = runtime.services.modelSimulator.operations.length

  await page.goto(`${runtime.services.webBase}/ic-007/image`, { waitUntil: 'networkidle' })
  const denied = page.getByTestId('image-creation-denied')
  await expect(denied).toBeVisible()
  await expect(denied.getByRole('heading')).toHaveText('无权访问 AI 图片创作')
  await expect(denied).toContainText('当前账号没有可访问的无限画布工作空间')
  await expect(page.getByTestId('image-creation-workbench')).toHaveCount(0)
  await expect(page.getByTestId('image-task-detail')).toHaveCount(0)
  await expect(denied.getByRole('link', { name: '返回工作空间总览' })).toHaveAttribute('href', '/workbench')
  assertNoGenerationTraffic(traffic)
  expectNoNewModelRequests(runtime, requestsBefore, operationsBefore)

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(denied).toBeVisible()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(1)
      await captureImageScreenshot(page, `21-denied-${colorScheme}-${width}.png`)
    }
  }
  expect(blocked).toEqual([])
})

function assertNoGenerationTraffic(traffic: ReturnType<typeof recordGenerationTraffic>): void {
  expect(traffic.submits).toHaveLength(0)
  expect(traffic.collects).toHaveLength(0)
}
