import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { withChat, chatControls, submitQuestion } from './support/qa-ica-browser.mts'

async function conversation(page: Page) {
  const { field, requests, send, panel } = chatControls(page)
  const first = '保持雪夜构图，主色用蓝色'
  await send(first)
  expect(requests[0]?.expectedModel).toEqual({ modelId: 'vendor-l-canvas-chat-v1', configVersion: 1 })
  for (let i = 2; i <= 11; i++) await send('第' + i + '次调整灯光')
  await expect(panel).toContainText(first)
  await expect(panel).toContainText('第 11 轮')
  await page.reload()
  await expect(panel).toContainText(first)
  expect(requests).toHaveLength(11)
  await field('history-new').click()
  await expect(panel).not.toContainText(first)
  await expect(field('history-select')).toContainText(first)
  await send('另一个夏日方案')
  expect(requests[11]?.previousTurnKey).toBeUndefined()
  await field('history-select').selectOption({ index: 2 })
  await expect(panel).toContainText(first)
  await expect(panel).not.toContainText('另一个夏日方案')
  await send('沿用首轮构图')
  expect(requests[12]?.previousTurnKey).toBe(requests[10]?.idempotencyKey)
  await field('assistant-run-panel').screenshot({ path: resolve('../../.cache/qa67/history.png') })
  for (let i = 13; i <= 26; i++) await send('第' + i + '次检查色温')
  await page.reload()
  await expect(panel).toContainText('第 26 轮')
  await expect(panel).not.toContainText(first)
  await page.getByRole('button', { name: '查看更早记录' }).click()
  await expect(panel).toContainText(first)
  await expect(panel).toContainText('第 26 轮')
  expect(requests).toHaveLength(27)
  await send('继续调整')
  expect(requests[27]?.previousTurnKey).toBe(requests[26]?.idempotencyKey)
}
async function lostReceipt(page: Page) {
  const field = (id: string) => page.getByTestId(id)
  await field('history-new').click()
  let runs = 0
  await page.route('**/assistant/run', async (route) => {
    runs++
    const saved = await route.fetch()
    expect(saved.status()).toBe(200)
    await route.abort()
  })
  await submitQuestion(page, '新对话首轮回执已保存')
  await expect(field('run-error')).toBeVisible()
  await page.reload()
  await expect(field('history-transcript')).toContainText('新对话首轮回执已保存')
  expect(runs).toBe(1)
}
test('IC-010 长对话完整显示，刷新与重开只读，另起对话不串轮', async ({ page }) => {
  await withChat(page, async (page) => {
    await conversation(page)
    await lostReceipt(page)
  })
})
