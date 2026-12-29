import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openGenerationTask } from './jm-010-generation-web-flow.mts'
import { expect, type Page } from '@playwright/test'

export async function verifyDesign(page: Page, dir: string) {
  await page.setViewportSize({ width: 1440, height: 960 })
  const sidebar = page.getByTestId('narration-task-panel')
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('海岸漫游')
  await page.getByRole('button', { name: '任务改名' }).click()
  const name = page.getByTestId('narration-task-name')
  await expect(name).toBeFocused()
  expect(
    await name.evaluate(
      (el) =>
        el instanceof HTMLInputElement && el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ),
  ).toBe(true)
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
      await page.screenshot({ path: dir + '/' + theme + '-' + width + '.png', animations: 'disabled' })
      if (width === 390) {
        await second.scrollIntoViewIfNeeded()
        await page.screenshot({ path: dir + '/' + theme + '-cues.png' })
      }
    }
  }
}

export async function verifyReceiptDrawer(page: Page, dir: string) {
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.click()
  const open = page.getByRole('button', { name: '第 2 段回执' })
  await open.click()
  const drawer = page.getByRole('dialog', { name: '中断恢复与分段生成' })
  const receipt = drawer.getByTestId('narration-generation-segment-2')
  await expect(receipt).toBeInViewport()
  await expect(receipt).toHaveAttribute('data-has-version', 'false')
  await expect(receipt).toHaveAttribute('data-status', 'none')
  await page.screenshot({ path: dir + '/receipt-drawer.png', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await receipt.scrollIntoViewIfNeeded()
  await expect(receipt).toBeInViewport()
  await page.screenshot({ path: dir + '/receipt-mobile.png', animations: 'disabled' })
  expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
}

export async function verifyRemadeReceipt(page: Page, dir: string) {
  await page.getByRole('button', { name: '预览第 1 段' }).click()
  await page.getByRole('button', { name: '第 1 段回执' }).click()
  const drawer = page.getByRole('dialog', { name: '中断恢复与分段生成' })
  const receipt = drawer.getByTestId('narration-generation-segment-1')
  await expect(receipt).toBeInViewport()
  await expect(receipt).toHaveAttribute('data-has-version', 'true')
  await expect(receipt).toHaveAttribute('data-status', 'succeeded')
  await expect(receipt.getByTestId('narration-generation-state-1')).toBeInViewport()
  await expect(receipt.getByTestId('jm-price-1')).toBeInViewport()
  await page.screenshot({ path: dir + '/remade-receipt.png', animations: 'disabled' })
  await drawer.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(drawer).toHaveCount(0)
}

export async function verifySavedWork(page: Page, dir: string) {
  const save = page.getByTestId('narration-task-save')
  await save.click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expect(page.getByRole('radio', { name: '场景带看' })).toBeDisabled()
  const item = page.getByTestId('narration-task-item').filter({ hasText: '沙丘之上' })
  await expect(item).toHaveAttribute('aria-current', 'true')
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-script')).toHaveValue('')
  await item.click()
  await expect(page.getByTestId('narration-task-name')).toHaveValue('沙丘之上')
  await expect(page.getByTestId('narration-task-script')).toHaveValue(
    '日落时风从沙丘那头吹来。\n沿着山脊，望见远方的海。',
  )
  await expect(page.getByTestId('narration-budget-estimated-total')).toBeVisible()
  await expect(page.getByTestId('jm-cost-summary')).toHaveText('待核价 · 未套用人物与音色')
  await expect(page.getByTestId('narration-budget-estimated-total')).toHaveText('预估总计 费用待核对')
  await expect(page.getByTestId('narration-budget-actual-total')).toHaveText('账本净额 0.000000 元')
  await page.evaluate(() => window.scrollTo(0, 0))
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await page.screenshot({ path: dir + '/saved-' + colorScheme + '.png', animations: 'disabled' })
  }
}

export async function verifyReadonlyTask(page: Page, services: NarrationWebServices, taskId: string) {
  await expect(page.getByRole('heading', { name: '选择任务查看作品' })).toBeVisible()
  await expect(page.getByTestId('narration-task-save')).toHaveCount(0)
  await expect(page.getByTestId('narration-task-generate')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '管理人物与音色' })).toBeDisabled()
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('narration-task-generate')).toBeDisabled()
  await page.getByRole('button', { name: /折叠任务/u }).click()
  await page.getByRole('button', { name: /展开任务/u }).click()
  await page.getByRole('link', { name: '模型授权', exact: true }).click()
  await expect(page.getByTestId('narration-models-panel')).toBeInViewport()
}
