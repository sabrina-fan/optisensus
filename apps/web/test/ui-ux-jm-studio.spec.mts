import { videoBill } from './support/jm-cny-gateway.mts'
import { expect, test, type Page } from '@playwright/test'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { createTourWithOutfits } from './support/jm-008-reference-web-common.mts'
import {
  openGenerationTask,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
} from './support/jm-010-generation-web-flow.mts'
import { prepareManualComposedTask, submitOperationCount } from './support/jm-011-remake-web-flow.mts'

async function views(page: Page, state: string) {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      const name = [state, width, colorScheme].join('-')
      await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBe(0)
      await expect.soft(page.getByTestId('narration-task-script')).toBeInViewport({ timeout: 500 })
    }
  }
}
async function checkDesk(page: Page) {
  const script = await page.getByTestId('narration-task-script').boundingBox()
  const cue = await page.getByRole('button', { name: '预览第 1 段' }).boundingBox()
  const run = await page.getByTestId('narration-task-generate').boundingBox()
  expect.soft(cue!.x).toBeLessThan(script!.x + script!.width)
  expect.soft(run!.x).toBeGreaterThan(script!.x + script!.width)
  for (const id of ['narration-task-save', 'narration-task-generate', 'jm-cost-summary']) {
    await expect.soft(page.getByTestId(id)).toBeInViewport({ ratio: 1 })
  }
  for (const button of ['复核片段', '合成与下载', '分段生成']) {
    await expect
      .soft(page.getByRole('button', { name: button, exact: true }))
      .toBeInViewport({ ratio: 1, timeout: 500 })
  }
}
async function writeScript(page: Page) {
  await page.getByTestId('narration-task-new').click()
  await views(page, 'empty')
  await expect.soft(page.getByRole('button', { name: '播放分镜台词' })).toHaveCount(0, { timeout: 500 })
  await page.getByTestId('narration-task-name').fill('风从海面吹来')
  await page
    .getByTestId('narration-task-script')
    .fill(
      '天刚亮，渔船就从码头出发了。\n穿过清晨的薄雾，岛上的灯塔渐渐露了出来。\n沿着石阶往上走，回头就能看见整片海湾。',
    )
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expect(page.getByTestId('narration-task-budget')).toHaveValue('100')
  await expect(page.getByTestId('narration-budget-actual-total')).toHaveText('账本净额 0.000000 元')
  await expect(page.getByTestId('narration-budget-estimated-total')).toHaveText('预估总计 费用待核对')
  await expect(page.getByTestId('narration-task-item').filter({ hasText: '风从海面吹来' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  await expect(page.getByTestId('narration-task-save')).toBeEnabled()
  await page.getByRole('button', { name: '预览第 2 段' }).press('Enter')
  await expect(page.getByTestId('jm-preview-line')).toContainText('灯塔')
  await views(page, 'script')
  await checkDesk(page)
}
async function checkTour(page: Page) {
  const id = await createTourWithOutfits(page)
  await page.getByTestId('narration-segment-text-0').fill('从玄关进来，右手边是朝南的客厅。')
  await expect(page.getByTestId('jm-preview-line')).toContainText('玄关')
  const inline = page.getByLabel('分镜 01 台词')
  await expect.soft(inline).toHaveValue('从玄关进来，右手边是朝南的客厅。', { timeout: 800 })
  await inline.fill('从玄关进来，右手边就是客厅。')
  await expect(page.getByTestId('narration-segment-text-0')).toHaveValue('从玄关进来，右手边就是客厅。')
  await views(page, 'tour')
  await checkDesk(page)
  await clickAndAwait(page, page.getByRole('button', { name: '保存分镜' }), 'PUT', '/segments', 200)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  const review = page.getByRole('button', { name: '复核片段', exact: true })
  await review.click()
  await expect(page.getByRole('dialog', { name: '复核片段' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('review.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(review).toBeFocused()
  await page.getByTestId('narration-task-item').filter({ hasText: '风从海面吹来' }).click()
  await expect(page.getByTestId('jm-preview-line')).toContainText('渔船')
  await page.locator('[data-testid="narration-task-item"][data-task-id="' + id + '"]').click()
  await expect(inline).toHaveValue('从玄关进来，右手边就是客厅。')
}
async function checkFilm(page: Page, s: NarrationWebServices) {
  const { taskId, composition } = await prepareManualComposedTask(s, {
    name: '海岸 · 两段复核',
    red4: syntheticClip({ color: 'red', seconds: 4 }),
    blue4: syntheticClip({ color: 'blue', seconds: 4 }),
  })
  await page.reload()
  await waitNarrationPage(page, s, true)
  await openGenerationTask(page, s, taskId)
  const before = submitOperationCount(s)
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute(
    'data-current-composition-id',
    composition.compositionId,
  )
  const open = page.getByRole('button', { name: '预览当前成片' })
  let grants = 0
  await page.route('**/final-compositions/' + composition.compositionId + '/read-grants', (route) => {
    grants++
    if (grants === 2) return route.fulfill({ status: 403, json: { message: '授权失效' } })
    return route.fallback()
  })
  await open.click()
  const player = page.getByTestId('final-preview-player')
  await expect(player).toHaveAttribute('data-composition-id', composition.compositionId)
  await expect(player).toBeInViewport()
  await expect.poll(() => player.evaluate((el) => (el as HTMLVideoElement).readyState)).toBeGreaterThan(1)
  await views(page, 'film')
  expect(grants).toBe(1)
  await page.getByRole('button', { name: '返回台词' }).click()
  await expect(player).toHaveCount(0)
  await open.click()
  await expect(page.getByRole('complementary').filter({ hasText: '生成费用' })).toContainText(
    '成片预览授权失败',
  )
  await expect.soft(player).toHaveCount(0, { timeout: 600 })
  expect(grants).toBe(2)
  await open.click({ timeout: 1500 })
  await expect(player).toHaveAttribute('data-composition-id', composition.compositionId)
  expect(grants).toBe(3)
  await page.getByTestId('narration-task-new').click()
  await expect(player).toHaveCount(0)
  expect(submitOperationCount(s)).toBe(before)
  return taskId
}

async function checkViewer(page: Page, s: NarrationWebServices, taskId: string) {
  const url = page.url()
  await page.context().clearCookies()
  await loginNarration(page, s, s.viewerEmail)
  await page.goto(url)
  await waitNarrationPage(page, s, false)
  const before = submitOperationCount(s)
  await page.locator('[data-testid="narration-task-item"][data-task-id="' + taskId + '"]').click()
  await expect(page.getByLabel('分镜 01 台词')).toBeDisabled()
  await expect(page.getByRole('button', { name: '保存分镜' })).toBeDisabled()
  await expect(page.getByTestId('narration-task-generate')).toBeDisabled()
  await page.getByRole('button', { name: '预览当前成片' }).click()
  await expect(page.getByTestId('final-preview-player')).toBeVisible()
  expect(submitOperationCount(s)).toBe(before)
  await page.screenshot({ path: test.info().outputPath('viewer.png'), animations: 'disabled' })
}
test('JM-001/008/014 · 口播与带看同屏编辑，只有已合成作品可预览成片', async ({ page }) => {
  const s = await startNarrationWebServices({
    bill: videoBill(),
    screenshotDir: test.info().outputDir,
    media: true,
  })
  const blocked: string[] = []
  try {
    await configureSegmentReviewBudgets(s)
    seedGenerationWebProfiles(s)
    await seedGenerationWebUsage(s)
    await blockExternal(page, s.webBase, blocked, [s.assetsBase])
    await loginNarration(page, s)
    await page.goto(
      s.webBase + '/workbench/jm/projects/' + s.projectId + '/narration?workspaceId=' + s.workspaceId,
    )
    await waitNarrationPage(page, s, true)
    const before = submitOperationCount(s)
    await writeScript(page)
    await checkTour(page)
    expect(submitOperationCount(s)).toBe(before)
    const taskId = await checkFilm(page, s)
    await checkViewer(page, s, taskId)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
