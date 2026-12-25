import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { UploadedAsset } from './editor-web-infra.mts'
import type { DeliveryWebServices } from './editor-delivery-web-services.mts'
import type { HandoffSeed } from './editor-delivery-web-handoff.mts'
import {
  assertDownloadMatches,
  assertSrtText,
  downloadExportItem,
  itemApiOf,
  probeRenderedVideo,
  readExportApi,
  verifyPackageDownload,
  type ExportApi,
  type PackageSourceTask,
} from './editor-delivery-web-verify.mts'

export type DeliveryPathContext = {
  label: string
  slug: string
  sourceProjectId: string
  targetProjectId: string
  targetProjectName: string
  replacement: UploadedAsset
  seed: HandoffSeed
}

export type FirstSubtitles = {
  first: string
  second: string
}

export async function editTargetRevisionOne(
  page: Page,
  ctx: DeliveryPathContext,
  subtitles: FirstSubtitles,
): Promise<void> {
  await expect(page.getByTestId('editor-draft-panel')).toBeVisible()
  await page.getByTestId('editor-add-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(1)
  await page.getByTestId('editor-replacement-asset').selectOption(ctx.replacement.assetId)
  await page.getByTestId('editor-replacement-from').fill('0')
  await page.getByTestId('editor-replacement-to').fill('12')
  const subtitleInputs = page.getByTestId('editor-draft-subtitle-text')
  await expect(subtitleInputs).toHaveCount(1)
  await subtitleInputs.first().fill(subtitles.first)
  await page.getByTestId('editor-draft-subtitle-add').click()
  await expect(subtitleInputs).toHaveCount(2)
  const rows = page.getByTestId('editor-draft-subtitle-row')
  await rows.nth(1).getByTestId('editor-draft-subtitle-from').fill('12')
  await rows.nth(1).getByTestId('editor-draft-subtitle-to').fill('36')
  await rows.nth(1).getByTestId('editor-draft-subtitle-text').fill(subtitles.second)
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 2 条字幕')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-notice')).toContainText('已另存为修订 1')
  await expect(page.getByTestId('editor-history-count')).toHaveText('2 个修订')
  await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 25000,
  })
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
}

export async function createExportAndWait(
  page: Page,
  expectedRevision: number,
  expectedRecordCount: number,
): Promise<string> {
  const button = page.getByTestId('editor-export-create')
  await expect(button).toBeEnabled({ timeout: 15000 })
  await button.click()
  await expect(page.getByTestId('editor-export-record')).toHaveCount(expectedRecordCount, {
    timeout: 90000,
  })
  const record = page.getByTestId('editor-export-record').first()
  await expect(record).toHaveAttribute('data-revision', String(expectedRevision))
  const exportId = await record.getAttribute('data-export-id')
  assert.ok(exportId, '导出记录应包含 data-export-id')
  await expect(record.locator('[data-testid="editor-export-item"][data-status="ready"]')).toHaveCount(3, {
    timeout: 90000,
  })
  await expect(page.getByTestId('editor-export-notice')).toContainText(
    `已生成导出记录（修订 ${expectedRevision}）`,
  )
  await expect(page.getByTestId('editor-export-error')).toHaveCount(0)
  return exportId
}

function sourceTaskOf(services: DeliveryWebServices, ctx: DeliveryPathContext): PackageSourceTask {
  const base: PackageSourceTask = {
    kind: ctx.seed.kind,
    id: ctx.seed.sourceId,
    version: 1,
    title: ctx.seed.sourceTitle,
  }
  if (ctx.seed.kind !== 'book-draft') return base
  return {
    ...base,
    book: {
      bookId: services.book.id,
      title: services.book.title,
      version: services.book.version,
      pageCount: services.book.pageCount,
      coverPage: services.book.coverPage,
    },
  }
}

type ExportDownloads = { video: Buffer; subtitle: Buffer; zip: Buffer }

async function downloadAllExportItems(
  page: Page,
  record: ReturnType<Page['locator']>,
  exported: ExportApi,
): Promise<ExportDownloads> {
  const video = await downloadExportItem(page, record, 'video')
  assertDownloadMatches(exported, 'video', video)
  assert.ok(video.fileName.endsWith(`-r${exported.revision}.mp4`), `视频文件名异常: ${video.fileName}`)
  await probeRenderedVideo(video.bytes)
  const subtitle = await downloadExportItem(page, record, 'subtitle')
  assertDownloadMatches(exported, 'subtitle', subtitle)
  assert.ok(subtitle.fileName.endsWith(`-r${exported.revision}.srt`), `字幕文件名异常: ${subtitle.fileName}`)
  const zip = await downloadExportItem(page, record, 'project')
  assertDownloadMatches(exported, 'project', zip)
  assert.ok(zip.fileName.endsWith(`-r${exported.revision}.zip`), `工程包文件名异常: ${zip.fileName}`)
  return { video: video.bytes, subtitle: subtitle.bytes, zip: zip.bytes }
}

export async function verifyExportedRevision(
  page: Page,
  services: DeliveryWebServices,
  ctx: DeliveryPathContext,
  input: { exportId: string; revision: number; subtitles: readonly string[] },
): Promise<ExportDownloads> {
  const record = page.locator(`[data-testid="editor-export-record"][data-export-id="${input.exportId}"]`)
  await expect(record).toHaveAttribute('data-revision', String(input.revision))
  const exported = await readExportApi(services, ctx.targetProjectId, input.exportId)
  assert.equal(exported.revision, input.revision)
  assert.equal(itemApiOf(exported, 'video').status, 'ready')
  const downloads = await downloadAllExportItems(page, record, exported)
  assertSrtText(downloads.subtitle, input.subtitles)
  await verifyPackageDownload({
    zipBytes: downloads.zip,
    revision: input.revision,
    exportId: input.exportId,
    sourceBytes: services.media.sourceMp4,
    replacementBytes: services.media.imagePng,
    expectedSubtitle: input.subtitles[0]!,
    sourceTask: sourceTaskOf(services, ctx),
  })
  return downloads
}

export async function reloadAndEditSecondRevision(
  page: Page,
  input: { firstSubtitle: string; secondSubtitle: string },
): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-history-count')).toHaveText('2 个修订')
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 2 条字幕')
  const firstInput = page.getByTestId('editor-draft-subtitle-text').first()
  await expect(firstInput).toHaveValue(input.firstSubtitle)
  await firstInput.fill(input.secondSubtitle)
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-history-count')).toHaveText('3 个修订')
  await expect(page.getByTestId('editor-notice')).toContainText('已另存为修订 2')
  await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 25000,
  })
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
}

export async function verifyHistoricalExportUnchanged(
  page: Page,
  services: DeliveryWebServices,
  ctx: DeliveryPathContext,
  input: { exportId: string; revision: number; expected: ExportDownloads },
): Promise<void> {
  const record = page.locator(`[data-testid="editor-export-record"][data-export-id="${input.exportId}"]`)
  await expect(record).toHaveAttribute('data-revision', String(input.revision))
  const exported = await readExportApi(services, ctx.targetProjectId, input.exportId)
  assert.equal(exported.revision, input.revision)
  const subtitle = await downloadExportItem(page, record, 'subtitle')
  assertDownloadMatches(exported, 'subtitle', subtitle)
  assert.deepEqual(subtitle.bytes, input.expected.subtitle)
  const zip = await downloadExportItem(page, record, 'project')
  assertDownloadMatches(exported, 'project', zip)
  assert.deepEqual(zip.bytes, input.expected.zip)
  await expect(page.getByTestId('editor-export-record')).toHaveCount(2)
}
