import { expect, test, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { setupDepthRuntime, createDepthCanvas, IC016_EMAIL } from './support/ic-016-depth-runtime.mts'
import {
  fillDepthForm,
  submitDepthForm,
  expectAction,
  waitForJobDetail,
  loginAs,
  openRemakeWorkbench,
  openCanvasWorkbench,
} from './support/ic-016-depth-ui.mts'

async function contrast(label: Locator) {
  return label.evaluate((element) => {
    function light(rgb: string) {
      const [r = 0, g = 0, b = 0] = Array.from(rgb.matchAll(/\d+/gu), ([v]) => {
        const s = Number(v) / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    let surface = element
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)')
      surface = surface.parentElement
    const a = light(getComputedStyle(element).color)
    const b = light(getComputedStyle(surface).backgroundColor)
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  })
}

async function checkOptions(page: Page, name: string, path: string) {
  const panel = page.getByTestId(name + '-depth-panel')
  const form = panel.getByTestId('depth-form')
  await form.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path: path.replace('.png', '-common.png'), animations: 'disabled' })
  const advanced = form.locator('summary').filter({ hasText: '高级参数' })
  const limit = form.getByTestId('depth-segment-frame-limit')
  await expect(form.getByTestId('depth-frame-count')).toBeVisible()
  expect.soft(await limit.isVisible()).toBe(false)
  await expect.soft(advanced).toHaveCount(1, { timeout: 250 })
  if (!(await advanced.count())) return
  await advanced.press('Enter')
  await advanced.press('Tab')
  await expect(limit).toBeFocused()
  const previous = await limit.inputValue()
  await limit.fill('28')
  await expect(form.getByTestId('depth-camera-motion')).toBeVisible()
  await form.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path: path.replace('.png', '-advanced.png'), animations: 'disabled' })
  await advanced.press('Space')
  await expect(limit).toBeHidden()
  await expect(advanced).toBeFocused()
  await advanced.press('Enter')
  await expect(limit).toHaveValue('28')
  await limit.fill(previous)
  await advanced.press('Space')
}

async function inspect(page: Page, name: 'remake' | 'canvas') {
  const area = page.getByTestId(name === 'canvas' ? 'canvas-depth-panel' : 'remake-workbench')
  for (const width of [390, 820, 1440]) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.setViewportSize({ width, height: 900 })
      const path = '../../.cache/ux-remake-depth/' + name + '-' + colorScheme + '-' + width + '.png'
      if (name === 'canvas') {
        const project = page.getByLabel('深度任务项目')
        await area.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
        await project.click({ trial: true })
        await expect(project).toBeInViewport()
        await page.screenshot({ path, animations: 'disabled' })
      } else {
        await page.getByTestId('remake-file-input').click({ trial: true })
        await area.screenshot({ path, animations: 'disabled' })
      }
      await checkOptions(page, name, path)
      expect.soft(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      if (name === 'canvas') {
        const label = area.locator('label[for="canvas-depth-project-select"]')
        const ratio = await contrast(label)
        console.log(colorScheme, width, ratio)
        expect.soft(ratio).toBeGreaterThanOrEqual(4.5)
      }
    }
  }
}

test('参考片可由键盘选择，画布深度项目标签在明暗主题中清晰可读', async ({ page }) => {
  const runtime = await setupDepthRuntime()
  try {
    const { services } = runtime
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.platformUrl, services.assets.url])
    const canvas = await createDepthCanvas(runtime, '运镜参考')
    await loginAs(page, runtime, IC016_EMAIL)
    await openRemakeWorkbench(page, runtime)
    await inspect(page, 'remake')
    const file = page.getByTestId('remake-file-input')
    await expect(file).toHaveAccessibleName('选择参考片')
    await expect(page.getByTestId('remake-import-button')).toBeDisabled()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('remake-refresh-button').press('Tab')
    await expect(file).toBeFocused()
    const picker = page.waitForEvent('filechooser')
    await page.keyboard.press('Enter')
    await (await picker).setFiles({ name: '雨夜.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(96) })
    await expect(page.getByTestId('remake-import-button')).toBeEnabled()
    await expect(file).toHaveAccessibleDescription('雨夜.mp4')
    await preserveSelection(page)
    await navigate(page)
    await openCanvasWorkbench(page, runtime, canvas.id)
    await inspect(page, 'canvas')
    await expect(page.getByLabel('深度任务项目')).toHaveValue(runtime.projectId)
    await depthFlow(page, runtime.projectId)
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})

async function navigate(page: Page) {
  const nav = page.getByRole('navigation', { name: '参考片操作' })
  await nav.getByRole('link', { name: '分镜复刻' }).press('Enter')
  await expect(page.getByTestId('remake-replica-panel')).toBeFocused()
  await page.getByTestId('replica-name-input').fill('雨夜追踪')
  await nav.getByRole('link', { name: '按时间取帧' }).press('Enter')
  await expect(page.getByTestId('remake-reference-detail')).toBeFocused()
  const summary = page.getByText('源版本与视频参数', { exact: true })
  const digest = page.getByTestId('reference-source-sha256')
  await expect(digest).toBeHidden()
  await summary.press('Enter')
  await expect(digest).toBeVisible()
  expect(await digest.evaluate((el) => el.closest('details')?.getAnimations({ subtree: true }).length)).toBe(
    0,
  )
  await summary.press('Space')
  await expect(digest).toBeHidden()
  await nav.getByRole('link', { name: '深度处理' }).press('Enter')
  const target = page.getByTestId('remake-depth-panel')
  await expect(target).toBeFocused()
  await expect(target.getByTestId('depth-profile-key')).toBeInViewport()
  await expect(page.getByTestId('replica-name-input')).toHaveValue('雨夜追踪')
}

async function depthFlow(page: Page, projectId: string) {
  const panel = page.getByTestId('canvas-depth-panel')
  await page.setViewportSize({ width: 390, height: 900 })
  const project = page.getByLabel('深度任务项目')
  await expect.soft(project.locator('option:checked')).not.toContainText(projectId, { timeout: 500 })
  await expect.soft(panel.getByTestId('depth-target-asset')).toBeHidden({ timeout: 500 })
  await expect
    .soft(panel.getByTestId('depth-source-select').locator('option:checked'))
    .toHaveText('合成深度源片.mp4', { timeout: 500 })
  expect.soft(await panel.innerText()).not.toContain('MP-005-D')
  await panel.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await expect.soft(panel.getByTestId('depth-submit-button')).toBeInViewport({ timeout: 500 })
  await panel.getByText('来源与版本详情', { exact: true }).press('Enter', { timeout: 2500 })
  await expect(panel.getByTestId('depth-target-asset')).toBeVisible()
  await expect(panel.getByTestId('depth-target-summary')).toContainText(projectId)
  await page.keyboard.press('Space')
  await panel.getByRole('button', { name: 'MediaKit 逐帧校准' }).click()
  await expect(panel.getByTestId('depth-submit-button')).toHaveCount(0)
  await panel.getByRole('button', { name: '原参数 · 高级' }).click()
  const advanced = panel.locator('summary').filter({ hasText: '高级参数' })
  await advanced.press('Enter', { timeout: 1500 })
  const limit = panel.getByTestId('depth-segment-frame-limit')
  await limit.fill('1')
  await advanced.press('Space')
  await panel.getByTestId('depth-submit-button').click()
  await expect(limit).toBeFocused()
  await expect(panel.getByTestId('depth-job-item')).toHaveCount(0)
  await fillDepthForm(page, { profileKey: 'depth-missing', frameCount: 3 })
  await submitDepthForm(page)
  const jobId = await expectAction(page, { state: 'error', code: 'MODEL_DEPTH_FRAMES_INVALID' })
  await waitForJobDetail(page, { status: 'failed', jobId })
  await expect(panel.getByTestId('depth-result')).toHaveCount(0)
  await expect(panel.getByTestId('depth-job-id')).toBeHidden()
  const failure = panel.getByTestId('depth-job-detail')
  await failure.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await expect(failure.getByTestId('depth-job-outcome')).toBeInViewport()
  expect((await panel.innerText()).match(/模型返回的深度帧缺失或不完整/gu)).toHaveLength(1)
  await page.screenshot({ path: '../../.cache/ux-remake-depth/failure-dark-390.png' })
  await panel.getByText('任务与调用详情', { exact: true }).press('Enter')
  await expect(panel.getByTestId('depth-job-id')).toContainText(jobId)
  await expect(panel.getByTestId('depth-job-id')).toBeVisible()
  await recover(page, panel, jobId)
}

async function recover(page: Page, panel: Locator, failedId: string) {
  await fillDepthForm(page, { profileKey: 'depth-track', frameCount: 6 })
  await submitDepthForm(page)
  const jobId = await expectAction(page, { state: 'success', code: '' })
  expect(jobId).not.toBe(failedId)
  await waitForJobDetail(page, { jobId, status: 'succeeded' })
  const download = panel.getByTestId('depth-video-download')
  await expect(download).toHaveAttribute('href', /^blob:/u)
  const video = panel.getByTestId('depth-video-preview')
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState > 0 || !!el.error))
    .toBe(true)
  if (await video.evaluate((el: HTMLVideoElement) => !!el.error)) {
    await expect(panel.getByText('浏览器无法预览此视频，可下载后在本机播放。')).toBeVisible()
    await expect(video).toBeHidden()
    await expect(download).toBeVisible()
  } else await expect(video).toBeVisible()
  await expect(panel.getByTestId('depth-writeback-status')).toHaveAttribute('data-status', 'written')
  await expect(panel.getByTestId('depth-job-id')).toBeHidden()
  await page.setViewportSize({ width: 820, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await panel
    .getByTestId('depth-job-detail')
    .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await page.screenshot({ path: '../../.cache/ux-remake-depth/success-light-820.png' })
  await expect(panel.getByTestId('depth-job-item')).toHaveCount(2)
  await panel.locator('[data-testid="depth-job-item"][data-job-id="' + failedId + '"]').click()
  await expect(panel.getByTestId('depth-job-outcome')).toBeVisible()
  await expect(panel.getByTestId('depth-result')).toHaveCount(0)
}

async function preserveSelection(page: Page) {
  const tools = page.getByRole('region', { name: '参考片导入与选择' })
  const results = page.getByRole('region', { name: '复刻与处理结果' })
  await expect(tools).toBeVisible()
  const file = tools.getByTestId('remake-file-input')
  const title = results.getByTestId('replica-name-input')
  await title.fill('未提交的分镜')
  const requests: string[] = []
  page.on('request', record)
  function record(request: import('@playwright/test').Request) {
    if (request.url().includes('/api/')) requests.push(request.url())
  }
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(title).toBeFocused()
    await expect(title).toHaveValue('未提交的分镜')
    await expect(file).toHaveAccessibleDescription('雨夜.mp4')
    const left = (await tools.boundingBox())!
    const main = (await results.boundingBox())!
    if (width === 1440) expect(left.x + left.width).toBeLessThanOrEqual(main.x)
    else expect(left.y + left.height).toBeLessThanOrEqual(main.y)
  }
  page.off('request', record)
  expect(requests).toEqual([])
}
