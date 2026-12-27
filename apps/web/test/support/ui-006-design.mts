import { expect, type Page } from '@playwright/test'

export async function verifyDesign(page: Page, dir: string) {
  await page.setViewportSize({ width: 1440, height: 960 })
  const sidebar = page.getByTestId('narration-task-panel')
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('海岸漫游')
  const script = page.getByTestId('narration-task-script')
  await script.fill('天边刚泛起鱼肚白。\n沿着海岸，去看第一道晨光。')
  await page.screenshot({ path: dir + '/workspace.png' })
  expect(await sidebar.evaluate((node) => node.clientHeight / innerHeight)).toBeGreaterThan(0.85)
  const tour = page.getByRole('radio', { name: '场景带看' })
  await tour.check()
  await expect(page.getByTestId('narration-task-kind')).toHaveValue('tour')
  await tour.press('ArrowLeft')
  await expect(page.getByTestId('narration-task-kind')).toHaveValue('narration')
  await page.getByRole('button', { name: '预览分段' }).click()
  const first = page.getByRole('button', { name: '预览第 1 段' })
  await expect(first).toBeFocused()
  await page.getByRole('button', { name: '播放分镜台词' }).click()
  await page.getByRole('button', { name: '预览第 2 段' }).click()
  await expect(page.getByRole('button', { name: '播放分镜台词' })).toBeVisible()
  const tool = page.getByRole('button', { name: '语速校准与均衡分段' })
  await tool.click()
  const drawer = page.getByRole('dialog', { name: '语速校准与均衡分段' })
  await expect(drawer).toBeVisible()
  await drawer.getByTestId('narration-task-speed').fill('5.2')
  await page.screenshot({ path: dir + '/drawer.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(tool).toBeFocused()
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('5.2')
  await expect(script).toHaveValue('天边刚泛起鱼肚白。\n沿着海岸，去看第一道晨光。')
  await expect(page.getByTestId('jm-preview-line')).toHaveText('沿着海岸，去看第一道晨光。')
}
export async function verifyThemes(page: Page, dir: string) {
  await page.getByTestId('narration-task-name').fill('海岸漫游')
  await page.getByTestId('narration-task-script').fill('天边刚泛起鱼肚白。\n沿着海岸，去看第一道晨光。')
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.focus()
  await page.keyboard.press('Space')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme: theme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(second).toBeFocused()
      await expect(second).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('jm-preview-line')).toHaveText('沿着海岸，去看第一道晨光。')
      await expect(second).toHaveCSS('outline-style', 'solid')
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(1)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: dir + '/' + theme + '-' + width + '.png' })
      if (width === 390) {
        await second.scrollIntoViewIfNeeded()
        await page.screenshot({ path: dir + '/' + theme + '-cues.png' })
      }
    }
  }
}
