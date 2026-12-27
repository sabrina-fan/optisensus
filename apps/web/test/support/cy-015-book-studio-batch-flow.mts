import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { STUDIO_SCRIPT } from '../../../api/test/support/book-studio-fixture.mts'
import { openStudio, uploadAudio, uploadPdf, type StudioWebServices } from './cy-011-book-studio-flow.mts'
import { runPairingFlow } from './cy-015-pairing-flow.mts'
import { root } from './identity-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-015')

async function shot(page: Page, testId: string, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.getByTestId(testId).screenshot({ path: resolve(screenshotDir, name) })
}

function itemAt(page: Page, index: number): Locator {
  return page.locator(`[data-testid="creation-batch-run-item"][data-index="${index}"]`)
}

function exportCardForRun(page: Page, runId: string): Locator {
  return page.locator('[data-testid="book-studio-export"]').filter({
    has: page.locator(`[data-testid="book-studio-export-creation"][data-run-id="${runId}"]`),
  })
}

async function batchRows(page: Page) {
  return page.getByTestId('creation-batch-run-item').evaluateAll((nodes) => {
    const attr = (node: Element, name: string): string => node.getAttribute(name) ?? ''
    return nodes.map((node) => ({
      index: attr(node, 'data-index'),
      mode: attr(node, 'data-mode'),
      status: attr(node, 'data-status'),
      runId: attr(node, 'data-run-id'),
      exportId: attr(node, 'data-export-id'),
      styleId: attr(node, 'data-style-id'),
      layout: attr(node, 'data-layout'),
      attempts: attr(node, 'data-attempts'),
      enrolled: attr(node, 'data-enrolled'),
      enrollStatus: attr(node, 'data-enroll-status'),
    }))
  })
}

async function choosePickStyles(page: Page, styleIds: string[]): Promise<void> {
  await page.getByTestId('creation-mode-pick').click()
  const checked = page.locator('[data-testid^="creation-style-STY-"][data-selected="true"] input')
  while ((await checked.count()) > 0) {
    await checked.first().uncheck()
  }
  for (const styleId of styleIds) {
    await page.getByTestId(`creation-style-${styleId}`).locator('input').check()
  }
  await expect(page.getByTestId('creation-style-count')).toHaveText(`已选 ${styleIds.length}/30`)
}

async function addBatchEntry(page: Page, mode: string): Promise<void> {
  const before = await page.getByTestId('creation-batch-item').count()
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(before + 1)
  await expect(page.getByTestId('creation-batch-item').last()).toHaveAttribute('data-mode', mode)
}

export async function prepareDraft(page: Page): Promise<void> {
  await page.getByTestId('book-studio-generate-ideas').click()
  const ideas = page.getByTestId('book-studio-idea')
  await expect.poll(() => ideas.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
  await ideas.first().getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  await page.getByTestId('book-studio-script-input').fill(STUDIO_SCRIPT)
  await page.getByTestId('book-studio-category-select').selectOption('mixed')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(draft).toHaveAttribute('data-revision', '2')
}

type SourceExport = { styleId: string; layout: string; exportId: string }

async function runSingleSource(page: Page): Promise<SourceExport> {
  await choosePickStyles(page, ['STY-02'])
  await page.getByTestId('creation-submit').click()
  const run = page.locator('[data-testid="creation-run"][data-kind="single"][data-mode="pick"]')
  await expect(run).toHaveCount(1, { timeout: 180_000 })
  await expect(run).toHaveAttribute('data-status', 'completed')
  const runId = await run.getAttribute('data-run-id')
  assert.ok(runId)
  const card = exportCardForRun(page, runId)
  await expect(card).toHaveCount(1, { timeout: 60_000 })
  const meta = card.getByTestId('book-studio-export-creation')
  const styleId = (await meta.getAttribute('data-style-id')) ?? ''
  const layout = (await meta.getAttribute('data-layout')) ?? ''
  const exportId = (await card.getAttribute('data-export-id')) ?? ''
  assert.ok(styleId && layout && exportId)
  return { styleId, layout, exportId }
}

type RetryContext = {
  failedRunId: string
  doneRunId: string
  doneSnapshot: Awaited<ReturnType<typeof batchRows>>[number]
}

async function assertPartialBatch(page: Page): Promise<RetryContext> {
  await expect(page.getByTestId('creation-batch-total')).toHaveText('总数 2')
  await expect(page.getByTestId('creation-batch-completed')).toHaveText('已完成 1')
  await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 1')
  await expect(page.getByTestId('creation-batch-enrolled')).toHaveText('已入工程 1')
  await expect(page.getByTestId('creation-batch-enroll-failed')).toHaveText('入工程失败 0')
  await expect(page.getByTestId('creation-batch-retried')).toHaveText('已补交 0')
  const failed = itemAt(page, 1)
  await expect(failed).toHaveAttribute('data-mode', 'pick')
  await expect(failed).toHaveAttribute('data-status', 'failed')
  await expect(failed).toHaveAttribute('data-style-id', 'STY-02')
  await expect(failed).toHaveAttribute('data-layout', '1')
  await expect(failed).toHaveAttribute('data-attempts', '1')
  await expect(failed).toHaveAttribute('data-enrolled', 'false')
  await expect(failed.getByTestId('creation-batch-item-error')).toBeVisible()
  const done = itemAt(page, 2)
  await expect(done).toHaveAttribute('data-status', 'completed')
  await expect(done).toHaveAttribute('data-style-id', 'STY-03')
  await expect(done).toHaveAttribute('data-layout', '2')
  await expect(done).toHaveAttribute('data-attempts', '1')
  await expect(done).toHaveAttribute('data-enrolled', 'true')
  await expect(done).toHaveAttribute('data-enroll-status', 'enrolled')
  const failedRunId = (await failed.getAttribute('data-run-id')) ?? ''
  const doneRunId = (await done.getAttribute('data-run-id')) ?? ''
  assert.ok(failedRunId && doneRunId && failedRunId !== doneRunId)
  const doneRow = (await batchRows(page)).find((row) => row.index === '2')
  assert.ok(doneRow)
  return { failedRunId, doneRunId, doneSnapshot: doneRow }
}

async function submitAndRetryFailed(page: Page, services: StudioWebServices): Promise<void> {
  await choosePickStyles(page, ['STY-02', 'STY-03'])
  await addBatchEntry(page, 'pick')
  await addBatchEntry(page, 'pick')
  await expect(page.getByTestId('creation-batch-enroll')).toBeChecked()
  services.platform.failNext('writeComplete')
  await page.getByTestId('creation-batch-submit').click()
  const summary = page.getByTestId('creation-batch-summary')
  await expect(summary).toHaveAttribute('data-status', 'partial', { timeout: 180_000 })
  const context = await assertPartialBatch(page)
  await shot(page, 'creation-batch-view', '03-batch-partial.png')
  await itemAt(page, 1).getByTestId('creation-batch-retry').click()
  await expect(summary).toHaveAttribute('data-status', 'completed', { timeout: 180_000 })
  await expect(page.getByTestId('creation-batch-completed')).toHaveText('已完成 2')
  await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 0')
  await expect(page.getByTestId('creation-batch-enrolled')).toHaveText('已入工程 2')
  await expect(page.getByTestId('creation-batch-retried')).toHaveText('已补交 1')
  await expect(page.getByTestId('creation-notice')).toContainText('已补交第 1 条')
  const retried = itemAt(page, 1)
  await expect(retried).toHaveAttribute('data-status', 'completed')
  await expect(retried).toHaveAttribute('data-style-id', 'STY-02')
  await expect(retried).toHaveAttribute('data-layout', '1')
  await expect(retried).toHaveAttribute('data-attempts', '2')
  await expect(retried).toHaveAttribute('data-enrolled', 'true')
  await expect(retried.getByTestId('creation-batch-item-error')).toHaveCount(0)
  const retriedRunId = (await retried.getAttribute('data-run-id')) ?? ''
  assert.ok(retriedRunId && retriedRunId !== context.failedRunId)
  assert.ok((await retried.getAttribute('data-export-id'))?.length)
  const rows = await batchRows(page)
  assert.deepEqual(rows[1], context.doneSnapshot)
  await expect(exportCardForRun(page, retriedRunId)).toHaveCount(1, { timeout: 60_000 })
  await expect(exportCardForRun(page, context.doneRunId)).toHaveCount(1, { timeout: 60_000 })
  await shot(page, 'creation-batch-view', '04-batch-retry-completed.png')
}

async function queueFiveModes(page: Page, sourceExportId: string): Promise<void> {
  await choosePickStyles(page, ['STY-05', 'STY-07', 'STY-03'])
  for (let index = 0; index < 3; index += 1) await addBatchEntry(page, 'pick')
  await page.getByTestId('creation-mode-smart').click()
  await addBatchEntry(page, 'smart')
  await page.getByTestId('creation-mode-random').click()
  await addBatchEntry(page, 'random')
  await page.getByTestId('creation-mode-follow').click()
  await page.getByTestId('creation-follow-source').selectOption(sourceExportId)
  await addBatchEntry(page, 'follow')
  await page.getByTestId('creation-mode-free').click()
  await page.getByTestId('creation-free-brief').fill('批量验证自由创作确认与风格轮换')
  await page.getByTestId('creation-free-model').selectOption('free-default')
  await addBatchEntry(page, 'free')
  await expect(page.getByTestId('creation-batch-count')).toHaveText('队列 7/30')
  await expect(page.getByTestId('creation-batch-enroll')).toBeChecked()
  await shot(page, 'creation-batch', '05-five-mode-queue.png')
}

async function assertPreparedBatch(page: Page, source: SourceExport) {
  await expect(page.getByTestId('creation-batch-total')).toHaveText('总数 7')
  await expect(page.getByTestId('creation-batch-completed')).toHaveText('已完成 6')
  await expect(page.getByTestId('creation-batch-awaiting')).toHaveText('待确认 1')
  await expect(page.getByTestId('creation-batch-pending')).toHaveText('待处理 0')
  await expect(page.getByTestId('creation-batch-running')).toHaveText('处理中 0')
  await expect(page.getByTestId('creation-batch-enrolled')).toHaveText('已入工程 6')
  await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 0')
  await expect(page.getByTestId('creation-batch-retried')).toHaveText('已补交 0')
  await expect(page.getByTestId('creation-batch-run-item')).toHaveCount(7)
  const rows = await batchRows(page)
  assert.deepEqual(
    rows.map((row) => row.mode),
    ['pick', 'pick', 'pick', 'smart', 'random', 'follow', 'free'],
  )
  assert.deepEqual(
    rows.slice(0, 3).map((row) => [row.status, row.styleId, row.layout, row.enrolled]),
    [
      ['completed', 'STY-05', '1', 'true'],
      ['completed', 'STY-07', '0', 'true'],
      ['completed', 'STY-03', '2', 'true'],
    ],
  )
  assert.equal(new Set(rows.slice(0, 3).map((row) => row.layout)).size, 3)
  assert.equal(new Set(rows.map((row) => row.runId)).size, 7)
  assert.equal(new Set(rows.slice(0, 6).map((row) => row.exportId)).size, 6)
  for (const row of rows.slice(0, 6)) {
    assert.ok(row.runId && row.exportId, `第 ${row.index} 条缺少运行或成片`)
    assert.equal(row.enrollStatus, 'enrolled')
  }
  for (const row of rows.slice(3, 5)) {
    assert.ok(row.styleId.length > 0, `${row.mode} 应绑定风格`)
  }
  assert.equal(rows[5]!.styleId, source.styleId)
  assert.equal(rows[5]!.layout, source.layout)
  const free = rows[6]!
  assert.equal(free.status, 'awaiting-confirmation')
  assert.equal(free.exportId, '')
  assert.equal(free.enrolled, 'false')
  assert.equal(free.enrollStatus, 'none')
  assert.ok(free.runId.length > 0)
  return { rows: rows.slice(0, 6), freeRunId: free.runId }
}

async function submitFiveModes(page: Page, source: SourceExport) {
  await page.getByTestId('creation-batch-submit').click()
  const summary = page.getByTestId('creation-batch-summary')
  await expect(summary).toHaveAttribute('data-status', 'awaiting-confirmation', {
    timeout: 300_000,
  })
  const prepared = await assertPreparedBatch(page, source)
  await shot(page, 'creation-batch-view', '06-batch-five-modes-pending-free.png')
  return prepared
}

async function assertCompletedAfterConfirm(
  page: Page,
  before: Awaited<ReturnType<typeof batchRows>>,
  freeRunId: string,
) {
  await expect(page.getByTestId('creation-batch-summary')).toHaveAttribute('data-status', 'completed', {
    timeout: 120_000,
  })
  await expect(page.getByTestId('creation-batch-total')).toHaveText('总数 7')
  await expect(page.getByTestId('creation-batch-completed')).toHaveText('已完成 7')
  await expect(page.getByTestId('creation-batch-awaiting')).toHaveText('待确认 0')
  await expect(page.getByTestId('creation-batch-enrolled')).toHaveText('已入工程 7')
  await expect(page.getByTestId('creation-batch-failed')).toHaveText('失败 0')
  const rows = await batchRows(page)
  assert.deepEqual(rows.slice(0, 6), before)
  const free = rows[6]!
  assert.equal(free.status, 'completed')
  assert.equal(free.runId, freeRunId)
  assert.equal(free.mode, 'free')
  assert.ok(free.exportId.length > 0)
  assert.equal(free.enrolled, 'true')
  assert.equal(free.enrollStatus, 'enrolled')
}

async function confirmAndCheckStatus(page: Page, prepared: Awaited<ReturnType<typeof assertPreparedBatch>>) {
  const run = page.locator(`[data-testid="creation-run"][data-run-id="${prepared.freeRunId}"]`)
  await expect(run).toHaveCount(1)
  await run.getByTestId('creation-pending-confirm-checkbox').check()
  await run.getByTestId('creation-pending-confirm').click()
  await expect(run).toHaveAttribute('data-status', 'completed', { timeout: 240_000 })
  await assertCompletedAfterConfirm(page, prepared.rows, prepared.freeRunId)
  await expect(page.getByTestId('creation-notice')).toContainText('已确认自由创作的模型与计费条件')
  const refresh = page.getByTestId('creation-batch-refresh')
  await expect(refresh).toBeEnabled()
  await refresh.click()
  await expect(page.getByTestId('creation-notice')).toContainText('已刷新批次')
  const status = page.getByTestId('creation-batch-status')
  await expect(status).toBeVisible()
  await expect(status).toHaveAttribute('data-work-temp-files', '0')
  const text = (await status.textContent()) ?? ''
  assert.match(text, /active 0/u)
  assert.match(text, /queued 0/u)
  assert.match(text, /reservedBytes 0/u)
  assert.match(text, /临时文件 0 个/u)
  const metrics = (await page.getByTestId('creation-batch-metrics').textContent()) ?? ''
  assert.match(metrics, /并发上限/u)
  assert.match(metrics, /峰值在跑/u)
  assert.match(metrics, /峰值预留/u)
  assert.match(metrics, /CAS：/u)
  await shot(page, 'creation-batch-view', '07-batch-completed-status.png')
}

export async function runBatchFlow(
  page: Page,
  services: StudioWebServices,
  blocked: string[],
): Promise<void> {
  await openStudio(page, services)
  await uploadPdf(page)
  await runPairingFlow(page)
  await prepareDraft(page)
  const source = await runSingleSource(page)
  await submitAndRetryFailed(page, services)
  await queueFiveModes(page, source.exportId)
  const prepared = await submitFiveModes(page, source)
  await confirmAndCheckStatus(page, prepared)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('creation-error')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
}

async function completedFilms(page: Page) {
  const cards = page.getByTestId('book-studio-export')
  await expect(cards).toHaveCount(2)
  const films = await cards.evaluateAll((nodes) =>
    nodes.map((node) => ({ id: node.getAttribute('data-export-id'), sha: node.getAttribute('data-sha256') })),
  )
  assert.ok(films.every((film) => film.id && film.sha))
  return films
}

export async function verifyWithdrawnRetry(
  page: Page,
  services: StudioWebServices,
  sourceKey: string,
  withdraw: () => Promise<void>,
) {
  await openStudio(page, services)
  await uploadPdf(page)
  await prepareDraft(page)
  await choosePickStyles(page, [sourceKey])
  await addBatchEntry(page, 'pick')
  await page
    .getByTestId('creation-style-' + sourceKey)
    .locator('input')
    .uncheck()
  await choosePickStyles(page, ['STY-03'])
  await addBatchEntry(page, 'pick')
  await page.getByTestId('creation-mode-smart').click()
  await addBatchEntry(page, 'smart')
  services.platform.failNext('writeComplete')
  await page.getByTestId('creation-batch-submit').click()
  const summary = page.getByTestId('creation-batch-summary')
  await expect(summary).toHaveAttribute('data-status', 'partial', { timeout: 120000 })
  const failed = itemAt(page, 1)
  await expect(failed).toHaveAttribute('data-style-id', sourceKey)
  await expect(failed).toHaveAttribute('data-status', 'failed')
  await expect(itemAt(page, 2)).toHaveAttribute('data-style-id', 'STY-03')
  await expect(itemAt(page, 2)).toHaveAttribute('data-enrolled', 'true')
  const before = await batchRows(page)
  assert.deepEqual(
    before.map((row) => row.mode),
    ['pick', 'pick', 'smart'],
  )
  await expect(itemAt(page, 3)).toHaveAttribute('data-enrolled', 'true')
  const digests = await completedFilms(page)
  await withdraw()
  await page.reload()
  await expect(summary).toHaveAttribute('data-status', 'partial')
  assert.deepEqual(await batchRows(page), before)
  await failed.getByTestId('creation-batch-retry').click()
  await expect(failed).toHaveAttribute('data-attempts', '2')
  await expect(failed.getByTestId('creation-batch-item-error')).toContainText('BOOK_CREATION_STYLE_INVALID')
  await expect(failed).toHaveAttribute('data-style-id', sourceKey)
  await expect(failed).toHaveAttribute('data-export-id', '')
  await expect(failed).toHaveAttribute('data-enrolled', 'false')
  const after = await batchRows(page)
  assert.deepEqual(after.slice(1), before.slice(1))
  await shot(page, 'creation-batch-view', '09-mixed-withdrawn-retry.png')
  await page.reload()
  await expect(summary).toHaveAttribute('data-status', 'partial')
  assert.deepEqual(await batchRows(page), after)
  assert.deepEqual(await completedFilms(page), digests)
}
