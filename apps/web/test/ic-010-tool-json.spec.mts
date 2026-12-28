import { test, expect } from '@playwright/test'
import { withChat, chatControls, submitQuestion } from './support/qa-ica-browser.mts'

test('IC-010 明确切换工具方式才重新发送，历史和请求键隔离', async ({ page }, info) => {
  await withChat(page, async () => {
    const { field, requests, send } = chatControls(page)
    await field('grant-create').click()
    await expect(field('grant-select').locator('option')).toHaveCount(2)
    await field('grant-select').selectOption({ index: 1 })
    await expect(field('assistant-tool-mode')).toBeHidden()
    await page.getByText('高级设置', { exact: true }).click()
    await expect(field('assistant-tool-mode').locator('option[value="strict-json"]')).toBeDisabled()
    const mode = field('assistant-tool-mode')
    await expect(mode).toHaveValue('auto')
    await mode.selectOption('native')
    await expect(mode).toHaveValue('native')
    const question = '总结当前画布'
    await submitQuestion(page, question)
    await expect(field('run-error')).toBeVisible()
    await mode.selectOption('structured-json')
    await expect(field('history-transcript')).not.toContainText(question)
    await submitQuestion(page, question)
    await expect(field('run-error')).toBeVisible()
    await mode.selectOption('prompt-json')
    await expect(field('assistant-message')).toHaveValue(question)
    expect(requests).toHaveLength(2)
    await send(question)
    expect(requests.map((r) => r.toolMode ?? 'native')).toEqual(['native', 'structured-json', 'prompt-json'])
    expect(new Set(requests.map((r) => r.idempotencyKey)).size).toBe(3)
    for (const r of requests) {
      expect(r.expectedModel).toEqual({ modelId: 'vendor-l-canvas-chat-v1', configVersion: 1 })
      expect(r.previousTurnKey).toBeUndefined()
      expect(r.grantId).toBe(requests[0]?.grantId)
    }
    await expect(field('history-transcript')).toContainText(question)
    await mode.selectOption('native')
    await expect(field('history-select').locator('option')).toHaveCount(1)
    await mode.selectOption('prompt-json')
    await expect(field('history-transcript')).toContainText(question)
    expect(requests).toHaveLength(3)
    await field('assistant-run-panel').screenshot({ path: info.outputPath('mode.png') })
  })
})
