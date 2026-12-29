import { mkdir } from 'node:fs/promises'
import { expect, type Locator, type Page } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { createTourWithOutfits } from './jm-008-reference-web-common.mts'
import { createGenerationTaskViaApi, ownerApi, WEB_GEN_PROFILE } from './jm-010-generation-web-flow.mts'

async function createTask(services: NarrationWebServices, name: string, script: string) {
  const base = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks`
  const response = await ownerApi(services, 'POST', base, {
    name,
    kind: 'narration',
    script,
    scene: name + '场景',
    speed: 4,
    budget_cny: { currency: 'CNY', amount: '0.001200' },
    segments: [{ text: script, duration: 5 }],
    modelProfileKey: WEB_GEN_PROFILE,
    modelParameters: { prompt: '合成默认提示', durationSec: 5 },
  })
  expect(response.status, response.text).toBe(201)
  return (response.body.task as { id: string }).id
}

async function openTask(page: Page, taskId: string) {
  await page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`).click()
}

async function reloadWorkspace(page: Page) {
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
}

async function assertWithinViewport(page: Page, width: number, regions: readonly Locator[], label: string) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1)
  for (const region of regions) {
    const box = await region.boundingBox()
    expect(box, label).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(-1)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1)
  }
}

export async function verifyTaskDraftIsolation(page: Page, services: NarrationWebServices): Promise<void> {
  const first = await createGenerationTaskViaApi(services, {
    name: '隔离任务甲',
    segments: [{ text: '甲任务原始正文。', duration: 5 }],
    profileKey: WEB_GEN_PROFILE,
  })
  const second = await createTask(services, '隔离任务乙', '乙任务原始正文。')
  await reloadWorkspace(page)
  const name = page.getByTestId('narration-task-name')
  const script = page.getByTestId('narration-task-script')
  const budget = page.getByTestId('narration-task-budget')
  const library = page.getByTestId('narration-library-select')
  const draft = page.getByTestId('narration-draft-status')
  await openTask(page, first)
  await expect(name).toHaveValue('隔离任务甲')
  await expect(page.getByTestId('narration-task-media')).toContainText('人物参考.mp4')
  await name.fill('隔离任务甲草稿')
  await script.fill('甲任务草稿正文。\n甲任务草稿第二段。')
  await budget.fill('0.004321')
  await library.selectOption('')
  await expect(draft).toHaveAttribute('data-state', 'backed_up')
  await page.getByTestId('narration-task-new').click()
  await expect(script).toHaveValue('')
  await openTask(page, second)
  await expect(name).toHaveValue('隔离任务乙')
  await expect(script).toHaveValue('乙任务原始正文。')
  await expect(library).toHaveValue('')
  await expect(page.getByTestId('narration-task-media')).toContainText('尚未套用人物与音色')
  await expect(budget).toHaveValue('0.0012')
  await name.fill('隔离任务乙草稿')
  await script.fill('乙任务草稿正文。')
  await budget.fill('0.0023')
  await library.selectOption(services.authorizedLibraryId)
  await expect(draft).toHaveAttribute('data-state', 'backed_up')
  await reloadWorkspace(page)
  await openTask(page, second)
  await expect(draft).toHaveAttribute('data-state', 'restored')
  await expect(name).toHaveValue('隔离任务乙草稿')
  await expect(script).toHaveValue('乙任务草稿正文。')
  await expect(budget).toHaveValue('0.0023')
  await expect(library).toHaveValue(services.authorizedLibraryId)
  await expect(page.getByTestId('narration-task-media')).toContainText('尚未套用人物与音色')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await openTask(page, first)
  await expect(draft).toHaveAttribute('data-state', 'restored')
  await expect(name).toHaveValue('隔离任务甲草稿')
  await expect(script).toHaveValue('甲任务草稿正文。\n甲任务草稿第二段。')
  await expect(budget).toHaveValue('0.004321')
  await expect(library).toHaveValue('')
  await expect(page.getByTestId('narration-task-library')).toContainText(services.authorizedLibraryName)
  await expect(page.getByTestId('narration-task-media')).toContainText('人物参考.mp4')
  await expect(page.getByTestId('narration-task-media')).toContainText('音色参考.mp3')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
}

export async function verifyCloseResponsive(
  page: Page,
  services: NarrationWebServices,
  dir: string,
): Promise<void> {
  await mkdir(dir, { recursive: true })
  const taskId = await createGenerationTaskViaApi(services, {
    name: '三宽双主题验收',
    segments: [
      { text: '清晨的风穿过山谷。', duration: 5 },
      { text: '阳光落在远处的山脊上。', duration: 5 },
    ],
    profileKey: WEB_GEN_PROFILE,
  })
  await reloadWorkspace(page)
  await openTask(page, taskId)
  await expect(page.getByTestId('narration-task-name')).toHaveValue('三宽双主题验收')
  const save = page.getByTestId('narration-task-save')
  const regions = [page.getByTestId('narration-task-panel'), page.getByTestId('narration-editor')]
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme: theme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await assertWithinViewport(page, width, regions, theme + '-' + width)
      await save.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(save).toBeFocused()
      await expect(save).toHaveCSS('outline-style', 'solid')
      if (width === 390) {
        const durations = await page.getByTestId('narration-task-panel').evaluate((node) =>
          getComputedStyle(node)
            .transitionDuration.split(',')
            .map((value) => Number.parseFloat(value)),
        )
        expect(durations.every((value) => value === 0)).toBe(true)
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: dir + '/responsive-' + theme + '-' + width + '.png' })
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
}

export async function verifyTourResponsive(page: Page, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  await createTourWithOutfits(page)
  const regions = [page.getByTestId('narration-task-panel'), page.getByTestId('narration-editor')]
  const settings = page.getByTestId('tour-settings-panel')
  for (const [width, theme, motion] of [
    [768, 'light', 'no-preference'],
    [390, 'dark', 'reduce'],
  ] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: motion })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await assertWithinViewport(page, width, regions, 'tour-' + theme + '-' + width)
    await settings.scrollIntoViewIfNeeded()
    await expect(settings).toBeInViewport()
    await expect(page.getByTestId('tour-notes')).toBeVisible()
    await page.screenshot({ path: dir + '/tour-' + theme + '-' + width + '.png' })
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
}
