import { expect, type Page } from '@playwright/test'
import assert from 'node:assert/strict'
import type { EditRevisionWebServices } from './cy-007-edit-revision-web-services.mts'
import { configureMedia } from '../../../api/test/support/edit-revision-auto-frames.mts'
export async function verifyFrames(page: Page, services: EditRevisionWebServices) {
  const points: number[][] = []
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') calls.push(new URL(r.url()).pathname)
  })
  await page.route('**/layout-preview', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { outputVersionId?: string }
    if (json.outputVersionId)
      points.push(configureMedia(services.simulator, json.outputVersionId, 'render', 10000))
    await route.fulfill({ response })
  })
  const panel = page.getByTestId('layout-display')
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: '生成三张排版图' }).click()
  await expect(panel.locator('img')).toHaveCount(3, { timeout: 80000 })
  const a = panel.getByTestId('layout-frame-A')
  const sha = await a.locator('img').getAttribute('data-digest')
  await panel.screenshot({ path: '../../.cache/layout-frame/auto.png' })
  assert.equal(
    new Set(
      await panel.locator('img').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-digest'))),
    ).size,
    3,
  )
  await a.locator('input').fill('20')
  await expect(a.getByRole('button', { name: '保存展示帧' })).toBeDisabled()
  await expect(a).toContainText('超出当前片段')
  await a.locator('input').fill('0')
  await a.getByRole('button', { name: '保存展示帧' }).click()
  await expect(a).toContainText('手选', { timeout: 20000 })
  await page.reload()
  await page.getByTestId('edit-list-item').click()
  await expect(a).toContainText('手选')
  await a.getByRole('button', { name: '预览此帧' }).click()
  await expect(a.locator('img')).toBeVisible({ timeout: 25000 })
  assert.notEqual(await a.locator('img').getAttribute('data-digest'), sha)
  await a.screenshot({ path: '../../.cache/layout-frame/manual.png' })
  await a.getByRole('button', { name: '恢复自动' }).click()
  await expect(a).not.toContainText('手选')
  assert.deepEqual(points.flat(), [5000, 5000, 5000, 0])
  console.info('CY-LAYOUT-FRAME', JSON.stringify({ points, calls: calls.map((p) => p.split('/').at(-1)) }))
  assert.ok(
    calls.every((p) => p.endsWith('/layout-preview') || p.endsWith('/read-grants')),
    JSON.stringify(calls),
  )
}
