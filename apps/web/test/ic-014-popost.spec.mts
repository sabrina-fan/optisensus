import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { openPopostPage } from './support/ic-014-popost-ui.mts'
import { test, expect } from '@playwright/test'
import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import {
  runFontFailureAndRecoveryFlow,
  runViewerReadonlyFlow,
} from './support/ic-014-popost-failure-flow.mts'
import { runMixRenderRerenderFlow } from './support/ic-014-popost-flow.mts'
import {
  IC014_EMAIL,
  IC014_VIEWER_EMAIL,
  setupPopostRuntime,
  type PopostRuntime,
} from './support/ic-014-popost-runtime.mts'

let runtime: PopostRuntime

test.beforeAll(async () => {
  runtime = await setupPopostRuntime()
})

test.afterAll(async () => {
  await runtime?.close()
})

test('IC-014 场景编排、混合旁白预览、MP-007-P 内部许可渲染打包与换旁白重渲染', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => runMixRenderRerenderFlow(page, runtime),
  })
})

test('IC-014 缺字体阻断不发布错误成片、修正后自研引擎恢复与只读角色', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => runFontFailureAndRecoveryFlow(page, runtime),
  })
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_VIEWER_EMAIL,
    run: async ({ page }) => runViewerReadonlyFlow(page, runtime),
  })
})

test('场景编辑工具与预览切换宽度后保留当前镜头和草稿', async () => {
  await runPopostLoggedInFlow({
    runtime,
    email: IC014_EMAIL,
    run: async ({ page }) => {
      await openPopostPage(page, runtime)
      const preview = page.getByRole('region', { name: '分镜草稿预览' })
      await preview.getByRole('button', { name: '下一镜' }).press('Enter')
      const heading = page.getByTestId('popost-scene-1-heading')
      await heading.fill('晚霞与海岸')
      await heading.press('ControlOrMeta+a')
      await heading.press('ArrowLeft')
      await heading.press('Shift+ArrowRight')
      const selection = () =>
        heading.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])
      expect(await selection()).toEqual([0, 1])
      await expect(preview).toContainText('02 / 02')
      await expect(
        page.getByRole('region', { name: '场景编辑工具' }).getByTestId('popost-scene-item').first(),
      ).toBeVisible({ timeout: 2000 })

      for await (const { width } of screenSizes(page)) {
        await page.evaluate(() => window.scrollTo(0, 0))
        await expect(heading).toBeInViewport()
        await expect(heading).toBeFocused()
        expect(await selection(), String(width)).toEqual([0, 1])
        await expect(preview).toBeInViewport()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await expect(preview).toContainText('02 / 02')
        await expect(heading).toHaveValue('晚霞与海岸')
        await expect(preview).toContainText('晚霞与海岸')
      }
    },
  })
})
