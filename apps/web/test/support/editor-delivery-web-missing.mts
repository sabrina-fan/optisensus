import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { DeliverySourceSeed } from './editor-delivery-web-services.mts'
import type { DeliveryWebServices } from './editor-delivery-web-services.mts'
import type { DeliveryPathContext } from './editor-delivery-web-export.mts'
import { fillHandoffForm, type HandoffSeed } from './editor-delivery-web-handoff.mts'
import { assertDownloadMatches, downloadExportItem, readExportApi } from './editor-delivery-web-verify.mts'

export async function triggerMissingExportError(
  page: Page,
  services: DeliveryWebServices,
  ctx: DeliveryPathContext,
  input: { expectedDraftSubtitle: string },
): Promise<void> {
  assert.equal(services.platform.markPendingDelete(ctx.replacement.versionId), true)
  const create = page.getByTestId('editor-export-create')
  await expect(create).toBeEnabled({ timeout: 15000 })
  await create.click()
  const error = page.getByTestId('editor-export-error')
  await expect(error).toBeVisible({ timeout: 30000 })
  await expect(error).toHaveAttribute('data-code', 'EXPORT_ASSET_MISSING')
  await expect(error).toContainText('素材缺失')
  await expect(error).toContainText('原工程与修订未受影响')
  await expect(page.getByTestId('editor-export-record')).toHaveCount(2)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('editor-history-count')).toHaveText('3 个修订')
  await expect(page.getByTestId('editor-draft-subtitle-text').first()).toHaveValue(
    input.expectedDraftSubtitle,
  )
}

export async function verifyMissingExportArchive(
  page: Page,
  services: DeliveryWebServices,
  ctx: DeliveryPathContext,
  input: { firstExportId: string; firstZip: Buffer },
): Promise<void> {
  const oldRecord = page.locator(
    `[data-testid="editor-export-record"][data-export-id="${input.firstExportId}"]`,
  )
  const exported = await readExportApi(services, ctx.targetProjectId, input.firstExportId)
  const zip = await downloadExportItem(page, oldRecord, 'project')
  assertDownloadMatches(exported, 'project', zip)
  assert.deepEqual(zip.bytes, input.firstZip)
}

export async function verifyMissingSourceHandoff(
  page: Page,
  services: DeliveryWebServices,
  source: DeliverySourceSeed,
  seed: HandoffSeed,
): Promise<void> {
  assert.equal(services.platform.markPendingDelete(source.sourceVersionId), true)
  await fillHandoffForm(page, source, seed)
  await page.getByTestId('editor-handoff-submit').click()
  const error = page.getByTestId('editor-handoff-error')
  await expect(error).toBeVisible({ timeout: 30000 })
  await expect(error).toHaveAttribute('data-code', 'HANDOFF_SOURCE_MISSING')
  await expect(error).toContainText('源素材缺失')
  await expect(error).toContainText('原任务与导出历史未受影响')
  await expect(page.locator('[data-testid="editor-handoff-item"]')).toHaveCount(0)
  await expect(page.getByTestId('editor-handoff-count')).toHaveText('共 0 条')
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
  await expect(page.getByTestId('editor-export-count')).toHaveText('共 0 条导出')
}
