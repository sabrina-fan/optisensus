import { expect, test } from '@playwright/test'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  IC017_EMAIL,
  createCopyThroughApi,
  setupScriptVideoRuntime,
  type ScriptVideoRuntime,
} from './support/ic-017-script-video-runtime.mts'
import { openScriptVideoPage } from './support/ic-017-script-video-ui.mts'

let runtime: ScriptVideoRuntime

test.beforeAll(async () => {
  runtime = await setupScriptVideoRuntime()
})

test.afterAll(async () => {
  await runtime?.close()
})

test('脚本视频切换副本后忽略旧副本的迟到详情回执', async () => {
  test.setTimeout(180_000)
  const first = await createCopyThroughApi(runtime, {
    requestKey: 'aux-state-copy-a',
    name: '迟到副本 A',
    sourceExampleId: 'pet-four-scripts',
  })
  const second = await createCopyThroughApi(runtime, {
    requestKey: 'aux-state-copy-b',
    name: '当前副本 B',
    sourceExampleId: 'pet-four-scripts',
  })
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => {
      await openScriptVideoPage(page, runtime)
      const detail = page.getByTestId('script-video-copy-detail')
      const currentCopyId = await detail.getAttribute('data-copy-id')
      const slow = currentCopyId === first.copy.copyId ? second : first
      const fast = currentCopyId === first.copy.copyId ? first : second
      const detailPath = new RegExp(`/script-videos/${slow.copy.copyId}$`, 'u')
      let releaseSlow!: () => void
      const slowReleased = new Promise<void>((resolve) => {
        releaseSlow = resolve
      })
      let markSlowRequested!: () => void
      const slowRequested = new Promise<void>((resolve) => {
        markSlowRequested = resolve
      })
      await page.route(detailPath, async (route) => {
        if (route.request().method() !== 'GET') return route.continue()
        markSlowRequested()
        await slowReleased
        await route.continue()
      })
      const slowItem = page.locator(
        `[data-testid="script-video-copy-item"][data-copy-id="${slow.copy.copyId}"]`,
      )
      const fastItem = page.locator(
        `[data-testid="script-video-copy-item"][data-copy-id="${fast.copy.copyId}"]`,
      )
      await slowItem.click()
      await slowRequested
      await fastItem.click()
      await expect(detail).toHaveAttribute('data-copy-id', fast.copy.copyId)
      releaseSlow()
      await page.waitForTimeout(400)
      await expect(detail).toHaveAttribute('data-copy-id', fast.copy.copyId)
    },
  })
})

test('脚本视频绕过禁用按钮重复提交时只发送一次保存请求', async () => {
  test.setTimeout(180_000)
  const copy = await createCopyThroughApi(runtime, {
    requestKey: 'aux-state-duplicate-save',
    name: '重复提交保护',
    sourceExampleId: 'pet-four-scripts',
  })
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => {
      await openScriptVideoPage(page, runtime)
      const item = page.locator(`[data-testid="script-video-copy-item"][data-copy-id="${copy.copy.copyId}"]`)
      await item.click()
      await expect(page.getByTestId('script-video-copy-detail')).toHaveAttribute(
        'data-copy-id',
        copy.copy.copyId,
      )
      await page.getByTestId('script-video-name-input').fill('重复提交保护已修改')

      let patches = 0
      await page.route(new RegExp(`/script-videos/${copy.copy.copyId}$`, 'u'), async (route) => {
        if (route.request().method() === 'PATCH') patches += 1
        await route.continue()
      })
      await page.getByTestId('script-video-save-button').evaluate((node) => {
        const button = node as HTMLButtonElement
        button.removeAttribute('disabled')
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      await expect(page.getByTestId('script-video-copy-detail')).toHaveAttribute('data-version', '2')
      await expect(page.getByTestId('script-video-notice')).toContainText('v2')
      expect(patches).toBe(1)
    },
  })
})
