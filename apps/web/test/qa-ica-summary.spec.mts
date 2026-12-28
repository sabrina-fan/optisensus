import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { withChat, chatControls, submitQuestion } from './support/qa-ica-browser.mts'

type SummaryCase = {
  tailLength: number
  checkpoint: string
  calls: string
  paginated: boolean
  suffix: string
}

async function conversation(page: Page, scenario: SummaryCase) {
  const { field, requests, send } = chatControls(page)
  const consent = page.getByRole('checkbox', { name: /本轮允许摘要/u })
  await expect(consent).not.toBeChecked({ timeout: 3000 })
  await expect(field('assistant-run-panel')).toContainText('最多额外调用 2 次，可能扣费')
  const scene = '远处站台的钟指向午夜，雪花沿蓝色的车窗滑落。镜头贴着玻璃缓缓向前，画面保留路灯的暖色倒影。'
  const { tailLength, checkpoint, calls, paginated, suffix } = scenario
  for (let i = 1; i <= 16; i++) {
    const length = i <= 10 ? 3980 : tailLength
    await send('雪夜' + i + '号 · ' + scene.repeat(100).slice(0, length))
  }
  expect(requests.every((r) => !r.compression)).toBe(true)
  await consent.check()
  await page.route('**/assistant/run', (route) => route.abort(), { times: 1 })
  await submitQuestion(page, '继续调整雪夜色温')
  await expect(field('run-error')).toBeVisible()
  await page.reload()
  await expect(field('history-transcript')).toContainText('第 16 轮', { timeout: 3500 })
  await expect(consent).not.toBeChecked()
  await consent.check()
  await send('继续调整雪夜色温')
  expect(requests[17]?.idempotencyKey).toBe(requests[16]?.idempotencyKey)
  expect(requests[16]?.compression).toEqual({
    accepted: true,
    canvasVersion: 1,
    modelId: 'vendor-l-canvas-chat-v1',
    configVersion: 1,
  })
  await expect(consent).not.toBeChecked()
  await expect(field('assistant-run-panel')).toContainText(checkpoint)
  await expect(field('assistant-run-panel')).toContainText(calls)
  await field('assistant-run-panel').screenshot({
    path: resolve('../../.cache/qa69/charged' + suffix + '.png'),
  })
  await page.reload()
  await expect(field('assistant-run-panel')).toContainText(checkpoint)
  await expect(consent).not.toBeChecked()
  const earlier = page.getByRole('button', { name: '查看更早记录' })
  if (paginated) await earlier.click()
  else await expect(earlier).toHaveCount(0)
  await expect(field('history-transcript')).toContainText('雪夜1号')
  expect(requests).toHaveLength(18)
  await send('保留雪夜蓝调，下一步做什么？')
  expect(requests[18]?.compression).toBeUndefined()
  await field('assistant-run-panel').screenshot({
    path: resolve('../../.cache/qa69/summary' + suffix + '.png'),
  })
}
test('IC-010 按轮同意摘要，刷新和翻页不补扣费', async ({ page }) => {
  await withChat(page, (chat) =>
    conversation(chat, {
      tailLength: 3980,
      checkpoint: '长期检查点已覆盖第 1–13 轮',
      calls: '本轮摘要调用 2 次',
      paginated: true,
      suffix: '',
    }),
  )
})

test('IC-010 后六轮短文本只调用一次摘要，刷新可直接回看首轮且不补扣费', async ({ page }) => {
  await withChat(page, (chat) =>
    conversation(chat, {
      tailLength: 2000,
      checkpoint: '长期检查点已覆盖第 1–10 轮',
      calls: '本轮摘要调用 1 次',
      paginated: false,
      suffix: '-short',
    }),
  )
})
