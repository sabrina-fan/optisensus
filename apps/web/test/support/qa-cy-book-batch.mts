import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import { STUDIO_SCRIPT, syntheticSpeechWav } from '../../../api/test/support/book-studio-fixture.mts'
import { uploadPdf } from './cy-011-book-studio-flow.mts'
import { openQaBookStudio, qaWriteScriptAndAudio } from './qa-cy-book-flow.mts'
import { qaShot } from './qa-cy-evidence.mts'
import { sha256Hex, verifyQaFilmPlaying } from './qa-cy-media-checks.mts'
import { qaApi, type QaCyServices } from './qa-cy-web-services.mts'

export type QaFreshBook = {
  bookId: string
  draftId: string
  audioBytes: Buffer
  audioSha: string
}

export type QaFreeRun = {
  runId: string
  exportId: string
  filmVersionId: string
  modelId: string
  pricingRuleId: string
}

type QaBatchItem = {
  index: number
  draftId: string
  mode: string
  status: string
  runId: string | null
  exportId: string | null
  styleId: string | null
  layoutOption: number | null
  attempts: number
  errorCode: string | null
  enroll: { status: string; projectId: string | null; handoffId: string | null } | null
}

type QaBatch = {
  id: string
  status: string
  enroll: boolean
  items: QaBatchItem[]
  summary: Record<string, number | Record<string, unknown> | null>
}

export type QaAutoBatch = {
  batch: QaBatch
  retried: QaBatch
  failedRunId: string | null
  doneItemBefore: QaBatchItem
  autoProjects: { completed: string; retried: string }
  exportIds: { completed: string; retried: string }
  filmVersionIds: { completed: string; retried: string }
}

function bookPath(services: QaCyServices, suffix: string): string {
  return `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/books${suffix}`
}

async function readQaBook(services: QaCyServices, bookId: string): Promise<Record<string, unknown>> {
  const response = await qaApi(services, 'GET', bookPath(services, `/${bookId}`))
  assert.equal(response.status, 200, `读取图书详情失败: ${response.text}`)
  return response.body.book as Record<string, unknown>
}

async function bookOptionValues(page: Page): Promise<string[]> {
  return page
    .getByTestId('book-studio-book-select')
    .locator('option')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value).filter(Boolean))
}

async function prepareFreshBook(page: Page, services: QaCyServices, projectId: string): Promise<QaFreshBook> {
  await openQaBookStudio(page, services, projectId)
  const before = new Set(await bookOptionValues(page))
  await uploadPdf(page)
  const select = page.getByTestId('book-studio-book-select')
  await expect.poll(async () => before.has(await select.inputValue()), { timeout: 30000 }).toBe(false)
  const bookId = await select.inputValue()
  assert.ok(bookId)
  const ideas = page.getByTestId('book-studio-idea')
  await page.getByTestId('book-studio-generate-ideas').click()
  await expect.poll(() => ideas.count(), { timeout: 30000 }).toBeGreaterThanOrEqual(3)
  await ideas.first().getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  const draftId = (await draft.getAttribute('data-draft-id')) ?? ''
  assert.ok(draftId)
  const audioBytes = syntheticSpeechWav()
  const audioSha = await qaWriteScriptAndAudio(page, STUDIO_SCRIPT, audioBytes)
  return { bookId, draftId, audioBytes, audioSha }
}

function exportCardForRun(page: Page, runId: string): Locator {
  return page.locator('[data-testid="book-studio-export"]').filter({
    has: page.locator(`[data-testid="book-studio-export-creation"][data-run-id="${runId}"]`),
  })
}

function runOf(page: Page, runId: string): Locator {
  return page.locator(`[data-testid="creation-run"][data-run-id="${runId}"]`)
}

async function submitAndConfirmFree(page: Page): Promise<{ runId: string; exportId: string }> {
  await page.getByTestId('creation-mode-free').click()
  const modelInfo = page.getByTestId('creation-free-model-info')
  await expect(modelInfo).toContainText('synthetic-book-free')
  await expect(page.getByTestId('creation-free-billing')).toContainText('定价规则 v1')
  await expect(page.getByTestId('creation-free-billing')).toContainText('总词元数')
  await expect(page.getByTestId('creation-free-billing')).toContainText('2400')
  await page.getByTestId('creation-free-model').selectOption('free-default')
  await page.getByTestId('creation-free-brief').fill('本地合成模型完成晨间习惯讲解')
  await page.getByTestId('creation-submit').click()
  const pending = page.locator(
    '[data-testid="creation-run"][data-mode="free"][data-kind="single"][data-status="awaiting-confirmation"]',
  )
  await expect(pending).toHaveCount(1, { timeout: 30000 })
  const runId = (await pending.getAttribute('data-run-id')) ?? ''
  assert.ok(runId)
  const pendingRun = runOf(page, runId)
  await expect(pendingRun.getByTestId('creation-pending-model')).toContainText('synthetic-book-free')
  await expect(pendingRun.getByTestId('creation-pending-billing')).toContainText('定价规则 v1')
  await pendingRun.getByTestId('creation-pending-confirm-checkbox').check()
  await pendingRun.getByTestId('creation-pending-confirm').click()
  await expect(pendingRun).toHaveAttribute('data-status', 'completed', { timeout: 180000 })
  await expect(pendingRun.getByTestId('creation-run-evidence')).toContainText('临时目录已清理 true')
  const card = exportCardForRun(page, runId)
  await expect(card).toHaveCount(1, { timeout: 60000 })
  const exportId = (await card.getAttribute('data-export-id')) ?? ''
  const revision = (await card.getAttribute('data-revision')) ?? ''
  const option = (await card.getAttribute('data-option')) ?? ''
  assert.ok(exportId && revision && option)
  await verifyQaFilmPlaying(card, revision, option)
  await qaShot(page, 'book-06-free-local-film.png')
  return { runId, exportId }
}

export async function runQaFreeCreation(
  page: Page,
  services: QaCyServices,
  projectId: string,
): Promise<{ book: QaFreshBook; free: QaFreeRun }> {
  const book = await prepareFreshBook(page, services, projectId)
  const { runId, exportId } = await submitAndConfirmFree(page)
  const detail = await readQaBook(services, book.bookId)
  const drafts = detail.drafts as { id: string; exports?: { id: string; filmVersionId: string }[] }[]
  const draft = drafts.find((entry) => entry.id === book.draftId)
  const exported = draft?.exports?.find((entry) => entry.id === exportId)
  assert.ok(exported?.filmVersionId, '自由创作成片应写入图书详情')
  const catalog = await qaApi(services, 'GET', bookPath(services, `/${book.bookId}/creation`))
  const runs = (catalog.body.creation as { runs: Record<string, unknown>[] }).runs
  const run = runs.find((entry) => entry.id === runId)
  assert.ok(run, '本地创作运行应可回读')
  const model = run.model as { modelId?: string } | null
  const billing = run.billing as { pricingRuleId?: string } | null
  assert.equal(model?.modelId, 'synthetic-book-free')
  assert.ok(billing?.pricingRuleId, '自由创作应绑定本地定价规则')
  return {
    book,
    free: {
      runId,
      exportId,
      filmVersionId: exported.filmVersionId,
      modelId: 'synthetic-book-free',
      pricingRuleId: billing.pricingRuleId,
    },
  }
}

function itemOf(raw: unknown): QaBatchItem {
  const record = raw as Record<string, unknown>
  const enroll = record.enroll as QaBatchItem['enroll']
  return {
    index: Number(record.index),
    draftId: String(record.draftId),
    mode: String(record.mode),
    status: String(record.status),
    runId: typeof record.runId === 'string' ? record.runId : null,
    exportId: typeof record.exportId === 'string' ? record.exportId : null,
    styleId: typeof record.styleId === 'string' ? record.styleId : null,
    layoutOption: typeof record.layoutOption === 'number' ? record.layoutOption : null,
    attempts: Number(record.attempts),
    errorCode: typeof record.errorCode === 'string' ? record.errorCode : null,
    enroll: enroll === null ? null : (enroll as QaBatchItem['enroll']),
  }
}

function batchOf(raw: unknown): QaBatch {
  const record = raw as Record<string, unknown>
  return {
    id: String(record.id),
    status: String(record.status),
    enroll: Boolean(record.enroll),
    items: (record.items as unknown[]).map(itemOf),
    summary: record.summary as QaBatch['summary'],
  }
}

async function postBatch(
  services: QaCyServices,
  bookId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await qaApi(services, 'POST', bookPath(services, `/${bookId}/creation/batch`), body)
  assert.equal(response.status, 200, `提交批量创作失败: ${response.text}`)
  assert.equal(response.body.status, 'ok')
  return response.body
}

async function retryBatch(
  services: QaCyServices,
  bookId: string,
  batchId: string,
): Promise<Record<string, unknown>> {
  const response = await qaApi(
    services,
    'POST',
    bookPath(services, `/${bookId}/creation/batches/${batchId}/retry`),
    { items: [1] },
  )
  assert.equal(response.status, 200, `补交失败项失败: ${response.text}`)
  assert.equal(response.body.status, 'ok')
  return response.body
}

function assertPartialBatch(batch: QaBatch): QaBatchItem {
  assert.equal(batch.status, 'partial')
  assert.equal(batch.items.length, 2)
  const failed = batch.items[0]!
  const done = batch.items[1]!
  assert.equal(failed.status, 'failed')
  assert.equal(failed.mode, 'pick')
  assert.equal(failed.styleId, 'STY-02')
  assert.equal(failed.attempts, 1)
  assert.equal(done.status, 'completed')
  assert.equal(done.styleId, 'STY-03')
  assert.ok(done.exportId && done.runId)
  assert.equal(done.enroll?.status, 'enrolled')
  assert.ok(done.enroll?.projectId)
  assert.equal(batch.summary.total, 2)
  assert.equal(batch.summary.completed, 1)
  assert.equal(batch.summary.failed, 1)
  assert.equal(batch.summary.enrolled, 1)
  return done
}

function assertRetriedBatch(retried: QaBatch, before: QaBatchItem): QaBatchItem {
  assert.equal(retried.status, 'completed')
  assert.equal(retried.summary.completed, 2)
  assert.equal(retried.summary.failed, 0)
  assert.equal(retried.summary.enrolled, 2)
  assert.equal(retried.summary.retried, 1)
  const item = retried.items[0]!
  assert.equal(item.status, 'completed')
  assert.equal(item.attempts, 2)
  assert.equal(item.styleId, 'STY-02')
  assert.ok(item.runId && item.exportId)
  assert.equal(item.enroll?.status, 'enrolled')
  assert.ok(item.enroll?.projectId)
  assert.deepEqual(retried.items[1], before)
  return item
}

function exportFilmVersion(detail: Record<string, unknown>, exportId: string): string {
  const drafts = detail.drafts as { exports?: { id: string; filmVersionId: string }[] }[]
  for (const draft of drafts) {
    const found = draft.exports?.find((entry) => entry.id === exportId)
    if (found) return found.filmVersionId
  }
  assert.fail(`未找到成片 ${exportId}`)
}

async function readBatchEverything(
  services: QaCyServices,
  bookId: string,
  batchId: string,
): Promise<{ batch: QaBatch; catalog: Record<string, unknown>; status: Record<string, unknown> }> {
  const fetched = await qaApi(services, 'GET', bookPath(services, `/${bookId}/creation/batches/${batchId}`))
  assert.equal(fetched.status, 200, fetched.text)
  const catalog = await qaApi(services, 'GET', bookPath(services, `/${bookId}/creation`))
  assert.equal(catalog.status, 200, catalog.text)
  const status = await qaApi(services, 'GET', bookPath(services, `/${bookId}/creation/batch/status`))
  assert.equal(status.status, 200, status.text)
  return {
    batch: batchOf(fetched.body.batch),
    catalog: catalog.body.creation as Record<string, unknown>,
    status: status.body.batchStatus as Record<string, unknown>,
  }
}

export async function runQaAutoBatch(
  services: QaCyServices,
  bookId: string,
  draftId: string,
): Promise<QaAutoBatch> {
  const batchId = 'qa-cy-batch-1'
  services.platform.failNext('writeComplete')
  const created = await postBatch(services, bookId, {
    batchId,
    enroll: true,
    items: [
      { draftId, mode: 'pick', styleIds: ['STY-02'] },
      { draftId, mode: 'pick', styleIds: ['STY-03'] },
    ],
  })
  const batch = batchOf(created.batch)
  const doneBefore = assertPartialBatch(batch)
  const beforeRetry = await readBatchEverything(services, bookId, batchId)
  assert.deepEqual(beforeRetry.batch, batch)
  const retriedBody = await retryBatch(services, bookId, batchId)
  const retried = batchOf(retriedBody.batch)
  const retriedItem = assertRetriedBatch(retried, doneBefore)
  assert.notEqual(retriedItem.runId, doneBefore.runId)
  const after = await readBatchEverything(services, bookId, batchId)
  assert.deepEqual(after.batch, retried)
  assert.equal(after.status.workTempFiles, 0)
  const runs = after.catalog.runs as { id: string; status: string }[]
  assert.ok(runs.some((run) => run.id === retriedItem.runId && run.status === 'completed'))
  assert.ok(
    runs.some((run) => run.status === 'failed'),
    '旧失败运行应保留在目录历史',
  )
  const detail = await readQaBook(services, bookId)
  return {
    batch,
    retried,
    failedRunId: batch.items[0]!.runId,
    doneItemBefore: doneBefore,
    autoProjects: {
      completed: doneBefore.enroll!.projectId!,
      retried: retriedItem.enroll!.projectId!,
    },
    exportIds: {
      completed: doneBefore.exportId!,
      retried: retriedItem.exportId!,
    },
    filmVersionIds: {
      completed: exportFilmVersion(detail, doneBefore.exportId!),
      retried: exportFilmVersion(detail, retriedItem.exportId!),
    },
  }
}

export async function readAutoFilmArtifact(
  services: QaCyServices,
  bookId: string,
  exportId: string,
): Promise<{ bytes: Buffer; sha256: string; playbackUrl: string }> {
  const detail = await readQaBook(services, bookId)
  const drafts = detail.drafts as {
    exports?: { id: string; playbackUrl?: string; sha256?: string }[]
  }[]
  let playbackUrl = ''
  for (const draft of drafts) {
    const found = draft.exports?.find((entry) => entry.id === exportId)
    if (found?.playbackUrl) playbackUrl = found.playbackUrl
  }
  assert.ok(playbackUrl, '自动入工程成片应提供本地播放地址')
  assert.match(playbackUrl, /^https?:\/\/127\.0\.0\.1(?::\d+)?\//u, '成片播放地址必须指向本机')
  const response = await fetch(playbackUrl)
  assert.equal(response.status, 200, `读取自动工程成片失败: ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  return { bytes, sha256: sha256Hex(bytes), playbackUrl: playbackUrl.split('?')[0]! }
}
