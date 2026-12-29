import { expect, test, type Page } from '@playwright/test'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  IC017_EMAIL,
  setupScriptVideoRuntime,
  type ScriptVideoRuntime,
} from './support/ic-017-script-video-runtime.mts'
import {
  openScriptVideoPage,
  expectExampleReadOnly,
  createCopyFromExample,
} from './support/ic-017-script-video-ui.mts'
let runtime: ScriptVideoRuntime
test.beforeAll(async () => {
  runtime = await setupScriptVideoRuntime()
})
test.afterAll(async () => {
  await runtime?.close()
})

async function capture(page: Page, key: string) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({
    path: test.info().outputPath(key + '.png'),
    fullPage: true,
    animations: 'disabled',
  })
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), key).toBe(true)
}

async function verifyGraph(page: Page, key: string) {
  const contrast = await page
    .getByTestId('script-video-example-graph-node')
    .first()
    .evaluate((node) => {
      function luminance(color: string) {
        const [r, g, b] = Array.from(color.matchAll(/\d+/gu), (m) => Number(m[0]) / 255).map((n) =>
          n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4,
        )
        if (r === undefined || g === undefined || b === undefined)
          throw new Error('无法读取节点颜色 ' + color)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const bg = luminance(getComputedStyle(node).backgroundColor)
      return Math.min(
        ...Array.from(node.children, (child) => {
          const fg = luminance(getComputedStyle(child).color)
          return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)
        }),
      )
    })
  expect.soft(contrast, key).toBeGreaterThanOrEqual(4.5)
  const button = page.getByTestId('script-video-example-copy-button')
  expect.soft(await button.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight), key).toBe(true)
}

async function matrix(page: Page, stage: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      const key = stage + '-' + width + '-' + colorScheme
      await capture(page, key)
      if (stage === 'example') {
        await verifyGraph(page, key)
        if (width === 390)
          await expect
            .soft(page.getByTestId('script-video-example-scripts'))
            .toBeInViewport({ ratio: 0.5, timeout: 700 })
      }
    }
  }
}

test('IC-017 暗色节点可读，首屏可另存，个人副本与预览无横向溢出', async () => {
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => {
      await openScriptVideoPage(page, runtime)
      await expectExampleReadOnly(page)
      await matrix(page, 'example')
      await createCopyFromExample(page, '晨光' + 'A'.repeat(56))
      await matrix(page, 'copy')
    },
  })
})

test('IC-017 加载失败重新进入，键盘展开连线与设置，折叠不改变生成意图', async () => {
  await runLoggedInFlow({
    runtime,
    email: IC017_EMAIL,
    run: async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
      await page.route(
        runtime.services.webBase + '/api/workbench/**/script-videos/examples',
        (route) => route.fulfill({ status: 503, json: { message: '暂时无法加载示例' } }),
        { times: 1 },
      )
      await openScriptVideoPage(page, runtime)
      await expect(page.getByTestId('script-video-load-error')).toBeVisible()
      await expect(page.getByTestId('script-video-example-copy-button')).toHaveCount(0)
      await capture(page, 'error')
      await page.getByTestId('script-video-reload-all').press('Enter')
      await expectExampleReadOnly(page)
      const graph = page.getByTestId('script-video-example-graph')
      await graph.getByText('查看连线与引用顺序').press('Enter')
      const edges = graph.getByTestId('script-video-example-graph-edges')
      await expect(edges).toBeVisible()
      await expect(edges).toHaveCSS('animation-name', 'none')
      await expect(edges).toContainText('node-01-video')
      await edges.screenshot({ path: test.info().outputPath('edges.png') })
      const start = runtime.services.modelSimulator.operations.length
      await createCopyFromExample(page, '镜头与设置')
      await expect(page.getByTestId('script-video-copy-detail')).toBeFocused()
      const toggle = page.getByText('拍摄与生成设置', { exact: true })
      const ai = page.getByTestId('script-video-ai-storyboard')
      await ai.check()
      await expect(toggle).toBeVisible()
      await toggle.press('Enter')
      await expect(ai).toBeHidden()
      await expect(page.getByText(/保存后将调用分镜模型/u)).toBeVisible()
      await page.keyboard.press('Enter')
      await expect(ai).toBeChecked()
      await ai.uncheck()
      await page.getByRole('navigation', { name: '脚本视频分区' }).getByText('渲染与下载').press('Enter')
      await expect(page.getByTestId('script-video-render-button')).toBeInViewport()
      expect(runtime.services.modelSimulator.operations).toHaveLength(start)
    },
  })
})
