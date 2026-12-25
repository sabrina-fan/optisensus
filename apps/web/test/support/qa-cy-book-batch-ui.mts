import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { verifyFilmPlaying } from './cy-011-book-studio-flow.mts'
import { openQaBookStudio, qaWaitStudioReady } from './qa-cy-book-flow.mts'
import { qaShot } from './qa-cy-evidence.mts'
import type { QaCyServices } from './qa-cy-web-services.mts'

export type QaBatchUiExpect = {
  projectId: string
  bookId: string
  draftId: string
  freeRunId: string
  freeExportId: string
  completedRunId: string
  completedExportId: string
  retriedRunId: string
  retriedExportId: string
}

async function selectBookAndDraft(page: Page, input: QaBatchUiExpect): Promise<void> {
  const select = page.getByTestId('book-studio-book-select')
  if ((await select.inputValue()) !== input.bookId) {
    await select.selectOption(input.bookId)
    await expect(page.getByTestId('book-studio-book')).toBeVisible()
  }
  const tab = page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${input.draftId}"]`)
  if ((await tab.count()) > 0) await tab.click()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-draft-id', input.draftId)
}

function exportCard(page: Page, exportId: string) {
  return page.locator(`[data-testid="book-studio-export"][data-export-id="${exportId}"]`)
}

async function assertPersistedBatch(page: Page, input: QaBatchUiExpect): Promise<void> {
  const summary = page.getByTestId('creation-batch-summary')
  await expect(summary).toHaveAttribute('data-status', 'completed', { timeout: 60000 })
  const rows = page.getByTestId('creation-batch-run-item')
  await expect(rows).toHaveCount(2)
  await expect(page.locator('[data-testid="creation-batch-run-item"][data-index="1"]')).toHaveAttribute(
    'data-attempts',
    '2',
  )
  await expect(page.locator('[data-testid="creation-batch-run-item"][data-index="1"]')).toHaveAttribute(
    'data-status',
    'completed',
  )
  await expect(page.locator('[data-testid="creation-batch-run-item"][data-index="1"]')).toHaveAttribute(
    'data-enrolled',
    'true',
  )
  const freeCard = exportCard(page, input.freeExportId)
  await expect(freeCard).toHaveCount(1, { timeout: 60000 })
  await expect(freeCard.getByTestId('book-studio-export-creation')).toHaveAttribute('data-mode', 'free')
  const retried = exportCard(page, input.retriedExportId)
  await expect(retried).toHaveCount(1, { timeout: 60000 })
  await expect(retried.getByTestId('book-studio-export-creation')).toHaveAttribute(
    'data-run-id',
    input.retriedRunId,
  )
  const completed = exportCard(page, input.completedExportId)
  await expect(completed).toHaveCount(1, { timeout: 60000 })
  await expect(completed.getByTestId('book-studio-export-creation')).toHaveAttribute(
    'data-run-id',
    input.completedRunId,
  )
  const revision = await retried.getAttribute('data-revision')
  const option = await retried.getAttribute('data-option')
  assert.ok(revision && option)
  await verifyFilmPlaying(retried, revision, option)
}

export async function verifyQaBatchUiPersisted(
  page: Page,
  services: QaCyServices,
  input: QaBatchUiExpect,
): Promise<void> {
  await openQaBookStudio(page, services, input.projectId)
  await selectBookAndDraft(page, input)
  await assertPersistedBatch(page, input)
  await qaShot(page, 'book-07-batch-reopened.png')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await qaWaitStudioReady(page)
  await selectBookAndDraft(page, input)
  await assertPersistedBatch(page, input)
  assert.equal(await exportCard(page, input.freeExportId).count(), 1)
}
