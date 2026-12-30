import { test } from 'node:test'
import type { StudioWebServices } from './support/cy-011-book-studio-flow.mts'
import { expect, type Page } from '@playwright/test'
import { openBatchHtml, withStudio } from './support/cy-batch-browser.mts'

test('CY-BATCH-QUEUE 独立 HTML 和正式工作台同账号筛选批次，取消失败后恢复并重开', { timeout: 255000 }, () =>
  withStudio(async (page, services) => {
    const html = await openBatchHtml(page, services)
    const htmlGate = services.platform.pauseNextRead()
    try {
      await html.getByRole('button', { name: '提交两条' }).click({ timeout: 5000 })
      await Promise.race([
        htmlGate.started,
        html
          .getByRole('alert')
          .filter({ hasText: /./ })
          .waitFor({ timeout: 35000 })
          .then(async () => {
            throw Error(await html.getByRole('alert').innerText())
          }),
      ])
      await html.getByText('刷新批次').click()
      await expect(html.getByRole('status')).toContainText('制作中 1 · 排队 1')
      await html.route('**/cancel-pending', (route) => route.abort(), { times: 1 })
      await html.getByText('取消本批排队项').click()
      await expect(html.getByRole('alert')).not.toBeEmpty()
      await expect(html.getByRole('status')).toContainText('排队 1')
      await html.getByText('取消本批排队项').click()
      await expect(html.getByRole('status')).toContainText('已取消 1')
      await html.screenshot({ path: '../../.cache/batch/queue-html.png' })
    } finally {
      htmlGate.release()
    }
    await expect(html.getByRole('status')).toContainText('完成 1', { timeout: 90000 })
    await html.reload()
    await expect(html.getByRole('status')).toContainText('已取消 1')
    const htmlId = await html.getByLabel('查看批次').inputValue()
    await html.close()
    await page.reload()
    await exerciseStudio(page, services, htmlId)
  }),
)

async function exerciseStudio(page: Page, services: StudioWebServices, htmlId: string) {
  const filter = page.getByRole('combobox', { name: '查看批次' })
  await expect(filter).toHaveValue(htmlId)
  await expect(page.getByTestId('creation-batch-cancelled')).toHaveText('已取消 1')
  const add = page.getByTestId('creation-batch-add')
  const submit = page.getByTestId('creation-batch-submit')
  await page.getByTestId('creation-mode-smart').click()
  await page.getByTestId('creation-batch-enroll').uncheck()
  await add.click()
  services.platform.failNext('writeComplete')
  await submit.click()
  await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 1', { timeout: 90000 })
  const previous = await filter.inputValue()
  await add.click()
  await add.click()
  const gate = services.platform.pauseNextRead()
  try {
    await submit.click()
    await Promise.race([
      gate.started,
      page
        .getByTestId('creation-error')
        .waitFor({ timeout: 35000 })
        .then(async () => {
          throw Error(await page.getByTestId('creation-error').innerText())
        }),
    ])
    await page.getByTestId('creation-batch-refresh').click()
    await expect(page.getByTestId('creation-batch-pending')).toHaveText('排队 1')
    const current = await filter.inputValue()
    expect(current).not.toBe(previous)
    await filter.selectOption('')
    await expect(page.getByText('取消本批排队项')).toHaveCount(0)
    await filter.selectOption(previous)
    await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 1')
    await filter.selectOption(current)
    const cancel = page.getByRole('button', { name: '取消本批排队项' })
    await page.route('**/cancel-pending', (route) => route.abort(), { times: 1 })
    await cancel.click()
    await expect(page.getByTestId('creation-error')).toBeVisible()
    await expect(cancel).toBeEnabled()
    await cancel.click()
    await expect(page.getByTestId('creation-batch-cancelled')).toHaveText('已取消 1')
    await page.getByTestId('creation-batch-view').screenshot({ path: '../../.cache/batch/queue-react.png' })
  } finally {
    gate.release()
  }
  await expect(page.getByTestId('creation-batch-completed')).toHaveText('已完成 1', { timeout: 90000 })
  await page.reload()
  await expect(page.getByTestId('creation-batch-cancelled')).toHaveText('已取消 1')
  await filter.selectOption(previous)
  await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 1')
  await filter.selectOption(htmlId)
  await expect(page.getByTestId('creation-batch-cancelled')).toHaveText('已取消 1')
}
