import { expect, test, type Page } from '@playwright/test'
import { openIcCanvasTool } from './support/panel-navigation.mts'
import {
  blockLocal,
  toggleReference,
  submitImageForm,
  expectTaskStatus,
  fillImageForm,
  loginImageUser,
  openImageWorkbench,
  recordGenerationTraffic,
} from './support/ic-007-image-flow.mts'
import { IC007_REFS, IC007_PROFILES, setupImageCreationRuntime } from './support/ic-007-image-runtime.mts'

async function capture(page: Page, stage: string) {
  for (const width of [390, 820, 1440])
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.setViewportSize({ width, height: 844 })
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      if (stage === 'image')
        await expect(page.getByTestId('image-generate-button')).toBeInViewport({ ratio: 1 })
      if (stage === 'library' || stage === 'editor' || stage === 'viewer') {
        const panel = page.getByTestId('prompt-panel')
        expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
        fullPage: true,
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
}

async function cancelPicker(page: Page) {
  const trigger = page.getByRole('button', { name: '从提示词库选择' })
  await trigger.click()
  const search = page.getByLabel('搜索提示词')
  await expect(page.getByTestId('prompt-picker')).toContainText('没有符合条件的提示词')
  await capture(page, 'empty')
  await expect(search).toBeFocused()
  await search.fill('薄雾')
  await search.press('Enter')
  await search.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(search).toHaveCount(0, { timeout: 500 })
  await expect(page.getByTestId('image-prompt-input')).toHaveValue('原草稿')
}

async function publish(page: Page) {
  await page.getByTestId('prompt-category-code').fill('scene')
  await page.getByTestId('prompt-category-name').fill('风景')
  await page.getByLabel('系统分类').check()
  await page.getByTestId('prompt-category-create').click()
  await page.getByTestId('prompt-form-title').fill('山景')
  await page.getByTestId('prompt-form-category').selectOption('scene')
  await page.getByTestId('prompt-form-text').fill('清晨的薄雾')
  await page.getByTestId('prompt-form-submit').click()
  await expect(page.getByTestId('prompt-item-source')).toContainText('系统')
  await page.getByText('加入我的素材', { exact: true }).click()
  await expect(page.getByText(/已加入我的素材/)).toBeVisible()
  await capture(page, 'library')
  await page.getByTestId('prompt-edit').click()
  await expect(page.getByTestId('prompt-form-title')).toBeFocused()
  await capture(page, 'editor')
  await page.getByTestId('prompt-form-cancel').click()
  await page.getByRole('link', { name: '分类', exact: true }).click()
  await expect(page.getByTestId('prompt-category-bar')).toBeFocused()
}

async function choose(page: Page) {
  await page.route('**/workbenches/ic/prompts?*', (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  })
  const trigger = page.getByRole('button', { name: '从提示词库选择' })
  await trigger.click()
  await page.getByText('读取失败，重试').click()
  const picker = page.getByTestId('prompt-picker')
  await expect(picker).toContainText('清晨的薄雾')
  await expect(picker.getByLabel('搜索提示词')).toBeFocused()
  await picker.getByLabel('筛选分类').selectOption('scene')
  await picker.getByLabel('搜索提示词').fill('不存在')
  await expect(picker).toContainText('没有符合条件的提示词')
  await picker.getByLabel('搜索提示词').fill('山景')
  await expect(picker).toContainText('清晨的薄雾')
  await expect(picker.getByLabel('筛选分类')).toHaveValue('scene')
  await capture(page, 'match')
  await picker.getByText('填入提示词').click()
  await expect(trigger).toBeFocused()
  await expect(page.getByTestId('image-prompt-input')).toHaveValue('清晨的薄雾')
  await expect(page.getByTestId('image-count-input')).toHaveValue('2')
  await expect(page.getByTestId('image-aspect-ratio-select')).toHaveValue('16:9')
}

test('图片草稿选词可退出、读取重试与筛选，填入正文不生成', async ({ page }) => {
  test.setTimeout(150000)
  const runtime = await setupImageCreationRuntime()
  try {
    const blocked = await blockLocal(page, runtime)
    await loginImageUser(page, runtime)
    await openImageWorkbench(page, runtime)
    const traffic = recordGenerationTraffic(page)
    const draft = { prompt: '原草稿', profileKey: IC007_PROFILES.standard, countInput: '2' }
    await fillImageForm(page, draft)
    await capture(page, 'image')
    await cancelPicker(page)
    const canvasId = await openIcCanvasTool(page, runtime.services.webBase, runtime.workspaceId, '提示词库')
    await publish(page)
    await openImageWorkbench(page, runtime)
    await fillImageForm(page, draft)
    await choose(page)
    await page.context().clearCookies()
    await loginImageUser(page, runtime, runtime.viewer.email)
    await openIcCanvasTool(page, runtime.services.webBase, runtime.workspaceId, '提示词库', { canvasId })
    await expect(page.getByTestId('prompt-item-text')).toHaveText('清晨的薄雾')
    await expect(page.getByTestId('prompt-form-submit')).toBeDisabled()
    await expect(page.getByText('加入我的素材', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('prompt-category-create')).toHaveCount(0)
    await capture(page, 'viewer')
    await openImageWorkbench(page, runtime, false)
    await expect(page.getByRole('button', { name: '从提示词库选择' })).toBeDisabled()
    await expect(page.getByTestId('image-prompt-input')).toHaveValue('')
    expect(traffic.submits).toEqual([])
    expect(runtime.services.modelSimulator.operations.filter((item) => item.kind === 'submit')).toHaveLength(
      0,
    )
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})

test('参考图生成后先看作品，按需核对参数与归档，预览不重复派单', async ({ page }) => {
  const runtime = await setupImageCreationRuntime()
  try {
    const blocked = await blockLocal(page, runtime)
    await loginImageUser(page, runtime)
    await openImageWorkbench(page, runtime)
    const traffic = recordGenerationTraffic(page)
    const url = runtime.services.webBase + '/ic-003/fixtures/mask-sample.png'
    await page.route('**/read-grants', (route) => {
      const versionId = new URL(route.request().url()).pathname.split('/').at(-2)
      return route.fulfill({
        json: { status: 'ok', grant: { versionId, method: 'GET', purpose: 'transfer', url } },
      })
    })
    await fillImageForm(page, {
      prompt: '四色网格，按冷暖分区，线条等宽',
      profileKey: IC007_PROFILES.standard,
      aspectRatio: '4:3',
    })
    await toggleReference(page, IC007_REFS.a.assetId)
    await submitImageForm(page)
    await expectTaskStatus(page, 'succeeded')
    await page.getByRole('button', { name: '查看成图' }).click()
    await expect(page.getByLabel('已归档成图')).toBeVisible()
    await capture(page, 'result')
    const snapshot = page.getByTestId('image-task-snapshot')
    await expect(snapshot).toBeHidden()
    await page.getByText('生成参数与请求记录', { exact: true }).click()
    await expect(snapshot).toBeVisible()
    await expect(page.getByTestId('image-task-reference')).toHaveAttribute(
      'data-asset-id',
      IC007_REFS.a.assetId,
    )
    await expect(page.getByTestId('image-task-fee')).toContainText('80 micros')
    expect(traffic.submits).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})
