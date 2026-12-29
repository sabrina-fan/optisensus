import { expect, test, type Page } from '@playwright/test'
import { assignMemberByEmail } from './support/permissions-web-api.mts'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  IC017_EMAIL,
  IC017_MEMBER_EMAIL,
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
      await expect(
        page.getByRole('region', { name: '示例与个人副本' }).getByTestId('script-video-copies'),
      ).toBeVisible({ timeout: 2000 })
      await expect(
        page.getByRole('region', { name: '脚本编辑与结果' }).getByTestId('script-video-example-detail'),
      ).toBeVisible()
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

function movieFixture(copyId: string) {
  const sha256 = 'b'.repeat(64)
  const fileName = '晨间散步-' + 'Coast2026'.repeat(12) + '.mp4'
  const now = '2026-12-26T12:00:00Z'
  const output = { width: 640, height: 360, frames: 90, fps: 30, videoCodec: 'h264', sha256, bytes: 29886 }
  const playback = {
    url: runtime.services.webBase + '/ic-013/fixtures/cuts.mp4',
    versionId: 'av_movie',
    method: 'GET',
    purpose: 'playback',
    expiresAt: '2099-01-01T00:00:00Z',
  }
  const render = {
    copyId,
    renderId: 'render1',
    archiveId: 'archive1',
    version: 1,
    attempt: 1,
    status: 'succeeded',
    requestKey: 'movie',
    title: '晨间散步',
    recipeDigest: sha256,
    outputVersionId: 'av_movie',
    outputSha256: sha256,
    outputBytes: output.bytes,
    fileName,
    manifest: { format: 'optisensus.render-manifest@1', engine: 'local', output },
    errorCode: null,
    errorMessage: null,
    updatedAt: now,
    playback,
  }
  const item = {
    id: 'movie',
    itemKey: 'output',
    kind: 'video',
    fileName,
    contentType: 'video/mp4',
    byteSize: output.bytes,
    sha256,
  }
  const archive = {
    id: 'archive1',
    projectId: runtime.projectId,
    workbench: 'ic',
    archiveKey: null,
    manifestSha256: sha256,
    generatedAt: now,
    itemCount: 1,
    manifest: null,
  }
  return { render, item, archive }
}

async function existingMovie(page: Page, copyId: string) {
  const { render, item, archive } = movieFixture(copyId)
  const base = '**/script-videos/' + copyId
  await page.route(base, async (route) => {
    const response = await route.fetch()
    const detail: unknown = await response.json()
    if (!detail || typeof detail !== 'object' || !('renders' in detail)) throw new Error('缺少副本渲染记录')
    await route.fulfill({ response, json: { ...detail, renders: [render] } })
  })
  let complete = false
  await page.route(base + '/renders/render1/archive**', async (route) => {
    if (route.request().url().endsWith('/retry')) complete = true
    const items = [
      complete
        ? { ...item, status: 'uploaded', versionId: 'av_saved', attempts: 2, lastErrorCode: null }
        : { ...item, status: 'failed', versionId: null, attempts: 1, lastErrorCode: 'UPLOAD_FAILED' },
    ]
    await route.fulfill({
      json: {
        status: 'ok',
        archive: {
          ...archive,
          items,
          status: complete ? 'complete' : 'partial_failure',
          uploadedCount: complete ? 1 : 0,
        },
      },
    })
  })
}

async function movieViews(page: Page, stage: string) {
  for (const width of [390, 820, 1440])
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height: 844 })
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.getByTestId('script-video-renders').evaluate((el) => el.scrollIntoView())
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
}

test('已有成片先看画面与归档操作，键盘展开明细不丢播放位置或重发渲染', async () => {
  await runLoggedInFlow({
    runtime,
    email: IC017_MEMBER_EMAIL,
    run: async ({ page }) => {
      await openScriptVideoPage(page, runtime)
      const copyId = await createCopyFromExample(page, '海岸长片')
      await existingMovie(page, copyId)
      const writes: string[] = []
      page.on('request', (req) => {
        if (req.method() === 'POST') writes.push(new URL(req.url()).pathname)
      })
      await page.reload({ waitUntil: 'networkidle' })
      const player = page.getByTestId('script-video-player')
      await expect(player).toBeVisible()
      await player.evaluate(async (el: HTMLVideoElement) => {
        await el.play()
        el.pause()
        el.currentTime = 1.2
      })
      await movieViews(page, 'failed-archive')
      const retry = page.getByTestId('script-video-archive-retry')
      await expect(retry).toBeVisible()
      await retry.click()
      const grant = page.getByTestId('script-video-download-grant')
      await expect(grant).toBeEnabled()
      await assignMemberByEmail(runtime.services.apiBase, runtime.workspaceId, IC017_MEMBER_EMAIL, 'viewer')
      await openScriptVideoPage(page, runtime, false)
      await expect(grant).toBeEnabled()
      await movieViews(page, 'readonly-movie')
      await page.evaluate(() => scrollTo(0, 0))
      await expect.soft(player).toBeInViewport()
      await player.evaluate(async (el: HTMLVideoElement) => {
        await el.play()
        el.pause()
        el.currentTime = 1.2
      })
      const item = page.getByTestId('script-video-archive-item')
      await expect.soft(item).toBeHidden({ timeout: 500 })
      for (const title of ['渲染清单', '归档明细']) {
        const toggle = page.getByText(title, { exact: true })
        await expect(toggle).toBeVisible()
        await toggle.focus()
        await page.keyboard.press('Enter')
        if (title === '归档明细') await expect(item).toBeVisible()
        else await expect(page.getByText(/输出 sha/)).toBeVisible()
        await page.keyboard.press('Enter')
        await expect(toggle).toBeFocused()
        await expect(page.getByText(/输出 sha/)).toHaveCount(0)
        await expect(item).toBeHidden()
        expect(await player.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeCloseTo(1.2, 1)
      }
      expect(writes).toEqual([expect.stringMatching(/\/renders\/render1\/archive\/retry$/u)])
    },
  })
})
