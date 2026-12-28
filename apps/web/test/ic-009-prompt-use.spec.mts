import assert from 'node:assert/strict'
import { expect, test, type Page } from '@playwright/test'
import { openIcCanvasTool, selectIcCanvasTool } from './support/panel-navigation.mts'
import {
  blockLocal,
  expectSucceededTask,
  fillImageForm,
  loginImageUser,
  openImageWorkbench,
  parseBody,
  recordGenerationTraffic,
  submitImageForm,
} from './support/ic-007-image-flow.mts'
import {
  IC007_PROFILES,
  IC007_VIEWER_EMAIL,
  setupImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

const prompt = '合成山景，斜光穿过薄雾'
async function publish(page: Page) {
  await page.getByTestId('prompt-category-code').fill('curated')
  await page.getByTestId('prompt-category-name').fill('构图')
  await page.getByLabel('系统分类').check({ timeout: 5000 })
  await page.getByTestId('prompt-category-create').click()
  await page.getByTestId('prompt-form-title').fill('山景')
  await page.getByTestId('prompt-form-category').selectOption('curated')
  await page.getByTestId('prompt-form-text').fill(prompt)
  await page.getByTestId('prompt-form-tags').fill('风景')
  await page.getByTestId('prompt-form-submit').click()
  await expect(page.getByTestId('prompt-item-source')).toContainText('系统')
}

async function verifyViewer(
  viewer: Page,
  runtime: Awaited<ReturnType<typeof setupImageCreationRuntime>>,
  canvasId: string,
) {
  await loginImageUser(viewer, runtime, IC007_VIEWER_EMAIL)
  await openIcCanvasTool(viewer, runtime.services.webBase, runtime.workspaceId, '提示词库', { canvasId })
  await expect(viewer.getByTestId('prompt-item-text')).toHaveText(prompt)
  await expect(viewer.getByTestId('prompt-edit')).toHaveCount(0)
  await selectIcCanvasTool(viewer, '我的素材')
  await expect(viewer.getByTestId('personal-receipt')).toHaveAttribute('data-entry-count', '0')
  await expect(viewer.getByTestId('personal-asset-item')).toHaveCount(0)
}

test('IC-009 系统提示词加入个人独立副本，选择只填正文，显式生图保留原参数', async ({
  page,
  browser,
}, info) => {
  const runtime = await setupImageCreationRuntime()
  const viewer = await browser.newPage({ serviceWorkers: 'block' })
  try {
    const blocked = await blockLocal(page, runtime)
    const otherBlocked = await blockLocal(viewer, runtime)
    await loginImageUser(page, runtime)
    const canvasId = await openIcCanvasTool(page, runtime.services.webBase, runtime.workspaceId, '提示词库')
    await publish(page)
    await page.getByText('加入我的素材', { exact: true }).click()
    await expect(page.getByText(/已加入我的素材/)).toBeVisible()
    await page.getByTestId('prompt-list-block').screenshot({ path: info.outputPath('personal.png') })
    await verifyViewer(viewer, runtime, canvasId)
    await openImageWorkbench(page, runtime)
    const traffic = recordGenerationTraffic(page)
    const expected = {
      prompt,
      profileKey: IC007_PROFILES.standard,
      aspectRatio: '16:9',
      count: 1,
      referenceAssetIds: [],
    }
    await fillImageForm(page, { prompt: '待替换', profileKey: expected.profileKey })
    await page.getByText('从提示词库选择', { exact: true }).click()
    await expect(page.getByTestId('prompt-picker')).toContainText(prompt)
    await page.getByTestId('prompt-picker').screenshot({ path: info.outputPath('picker.png') })
    await page.getByText('填入提示词', { exact: true }).click()
    await expect(page.getByTestId('image-prompt-input')).toHaveValue(prompt)
    assert.equal(traffic.submits.length, 0)
    await submitImageForm(page)
    await expectSucceededTask(page, expected)
    assert.equal(traffic.submits.length, 1)
    assert.deepEqual(parseBody(traffic.submits[0]!.body).parameters, { prompt })
    await openIcCanvasTool(page, runtime.services.webBase, runtime.workspaceId, '提示词库', {
      canvasId,
    })
    await page.getByTestId('prompt-delete').click()
    await expect(page.getByTestId('prompt-item')).toHaveCount(0)
    await openIcCanvasTool(page, runtime.services.webBase, runtime.workspaceId, '我的素材', {
      canvasId,
    })
    await expect(page.getByTestId('personal-asset-item')).toContainText(prompt)
    await openImageWorkbench(page, runtime)
    await expect(page.getByTestId('image-creation-status')).toHaveAttribute('data-state', 'idle')
    await expectSucceededTask(page, expected, false)
    assert.equal(traffic.submits.length, 1)
    assert.deepEqual([...blocked, ...otherBlocked], [])
  } finally {
    await viewer.close()
    await runtime.close()
  }
})
