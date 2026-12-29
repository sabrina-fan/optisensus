import { expect, test, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { setupDepthRuntime, createDepthCanvas, IC016_EMAIL } from './support/ic-016-depth-runtime.mts'
import { loginAs, openRemakeWorkbench, openCanvasWorkbench } from './support/ic-016-depth-ui.mts'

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
    await navigate(page)
    await openCanvasWorkbench(page, runtime, canvas.id)
    await inspect(page, 'canvas')
    await expect(page.getByLabel('深度任务项目')).toHaveValue(runtime.projectId)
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
