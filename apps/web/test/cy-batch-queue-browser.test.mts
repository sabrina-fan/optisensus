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

test('CY-BATCH-LIMIT 同账号 HTML 与 React 自动、手动提交并回读实际制作限制', { timeout: 240000 }, () =>
  withStudio(async (page, services) => {
    const requests: unknown[] = []
    page.context().on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/creation/batch')) {
        const body = request.postDataJSON() as { concurrency?: number }
        requests.push(body.concurrency)
      }
    })
    const html = await openBatchHtml(page, services)
    const manual = html.getByLabel('同时制作')
    await expect(manual).toHaveValue('')
    await manual.selectOption('1')
    await html.getByRole('button', { name: '提交两条' }).click()
    await expect(html.getByRole('status')).toContainText('完成 2', { timeout: 90000 })
    await expect(html.getByRole('status')).toContainText('本批上限 1')
    await html.locator('main').screenshot({ path: '../../.cache/batch/limit-html.png' })
    const original = await html.getByLabel('查看批次').inputValue()
    await html.close()
    await page.reload()
    await expect(page.getByTestId('creation-batch-live')).toContainText('本批上限 1')
    const selection = page.getByLabel('同时制作')
    await expect(selection).toHaveValue('')
    await expect(selection.locator('option')).toHaveCount(3)
    await page.getByTestId('creation-mode-smart').click()
    await page.getByTestId('creation-batch-enroll').uncheck()
    const add = page.getByTestId('creation-batch-add')
    const send = page.getByTestId('creation-batch-submit')
    await add.click()
    await send.click()
    await expect(page.getByTestId('creation-batch-live')).toContainText('自动 · 本批上限 2', {
      timeout: 90000,
    })
    await add.click()
    await add.click()
    await checkQuotaDrop(page)
    const gate = services.platform.pauseNextRead()
    try {
      await send.click()
      await gate.started
      await page.getByTestId('creation-batch-refresh').click()
      await expect(page.getByTestId('creation-batch-live')).toContainText('本批上限 1 · 制作中 1 · 排队 1')
      await page.getByTestId('creation-batch-view').screenshot({ path: '../../.cache/batch/limit-react.png' })
    } finally {
      gate.release()
    }
    await expect(page.getByTestId('creation-batch-completed')).toHaveText('已完成 2', { timeout: 90000 })
    await page.reload()
    await expect(page.getByTestId('creation-batch-live')).toContainText('本批上限 1 · 制作中 0 · 排队 0')
    await expect(page.getByLabel('查看批次')).not.toHaveValue(original)
    expect(requests).toEqual([1, undefined, 1])
  }),
)

async function checkQuotaDrop(page: Page) {
  const selection = page.getByLabel('同时制作')
  await selection.selectOption('2')
  await page.route(
    '**/creation/batch/status',
    async (route) => {
      const response = await route.fetch()
      const json = (await response.json()) as { batchStatus: { scheduler: { maxParallel: number } } }
      json.batchStatus.scheduler.maxParallel = 1
      await route.fulfill({ response, json })
    },
    { times: 1 },
  )
  await page.getByTestId('creation-batch-refresh').click()
  await expect(page.getByText('当前最多同时制作 1 条，请重新选择。')).toBeVisible()
  await expect(page.getByTestId('creation-batch-submit')).toBeDisabled()
  await selection.selectOption('1')
  await expect(page.getByTestId('creation-batch-submit')).toBeEnabled()
  await page.getByTestId('creation-batch').screenshot({ path: '../../.cache/batch/limit-controls.png' })
}
