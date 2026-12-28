import { expect, type Page } from '@playwright/test'
import assert from 'node:assert/strict'
import type { EditRevisionWebServices } from './cy-007-edit-revision-web-services.mts'
import { configureMedia } from '../../../api/test/support/edit-revision-auto-frames.mts'

export async function verifyLayoutChoice(page: Page, services: EditRevisionWebServices) {
  const scope = page.getByTestId('rev-vision-scope')
  const enable = page.getByRole('checkbox', { name: '启用视觉改片' })
  await expect(scope).toContainText('本次未附排版图')
  const points: number[][] = []
  await page.route('**/layout-preview', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { outputVersionId?: string }
    if (json.outputVersionId)
      points.push(configureMedia(services.simulator, json.outputVersionId, 'render', 10000))
    await route.fulfill({ response })
  })
  const select = page.getByLabel('排版方案')
  await select.selectOption('B')
  await page.getByRole('button', { name: '生成排版预览' }).click()
  await expect(page.getByAltText('排版 B 预览')).toBeVisible({ timeout: 20000 })
  await enable.check()
  await expect(scope).toContainText('自动附当前排版图 1 张')
  await select.selectOption('C')
  await expect(enable).not.toBeChecked()
  await expect(scope).toContainText('本次未附排版图')
  await page.getByRole('button', { name: '生成排版预览' }).click()
  await expect(page.getByAltText('排版 C 预览')).toBeVisible({ timeout: 20000 })
  await enable.check()
  await expect(scope).toContainText('方案 C')
  await scope.screenshot({ path: '../../.cache/cy-layout/scope.png' })
  await page.getByTestId('rev-patch-prompt-input').fill('请按选中的排版修改标题')
  const [reply] = await Promise.all([
    page.waitForResponse('**/patches/generate'),
    page.getByTestId('rev-generate-patch-button').click(),
  ])
  assert.equal(reply.status(), 201)
  const body = reply.request().postDataJSON() as { layoutPreview: { slot: string }; visionMode: string }
  assert.equal(body.layoutPreview.slot, 'C')
  assert.equal(body.visionMode, 'original')
  assert.deepEqual(points, [[5000], [5000]])
}
