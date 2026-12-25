import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { assertDownloadMatches, downloadExportItem, itemApiOf } from './editor-delivery-web-verify.mts'
import {
  pauseScreenshot,
  probePauseRenderedVideo,
  readPauseExportApi,
  readPauseProjectZip,
  type PauseWebServices,
} from './editor-pause-web-services.mts'

async function verifyOldRevisionView(page: Page, services: PauseWebServices): Promise<void> {
  await page.locator('[data-testid="editor-history-select"][data-revision="1"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText(
    '修订 1 · 替换首秒 · 缩短停顿 1 处 · 保留原音轨',
  )
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑开启 · 已确认 1 处 · 缩短 63 帧 · 输出 117 帧（3.9s）',
  )
  await expect(page.getByTestId('editor-preview-pause-cut')).toHaveAttribute('data-output-from-frame', '51')
  await expect(page.getByTestId('editor-preview-subtitle-position')).toContainText(
    '输出 67–97 帧（2.233s–3.233s） · 源 130–160 帧',
  )
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await expect(page.getByTestId('editor-export-target')).toContainText('当前查看修订 1')
  await pauseScreenshot(page, '11-old-trimmed-revision-readable.png')
}

async function verifyOldRevisionPackage(
  page: Page,
  record: ReturnType<Page['getByTestId']>,
  exported: Awaited<ReturnType<typeof readPauseExportApi>>,
): Promise<void> {
  const zip = await downloadExportItem(page, record, 'project')
  assertDownloadMatches(exported, 'project', zip)
  const unpacked = await readPauseProjectZip(zip.bytes)
  const manifest = unpacked.manifest as {
    project: { revision: number }
    snapshot: {
      pauseTrim?: {
        enabled: boolean
        appliedCutIds: string[]
        cuts: { id: string; fromFrame: number; toFrame: number }[]
      }
    }
  }
  assert.equal(manifest.project.revision, 1)
  assert.equal(manifest.snapshot.pauseTrim?.enabled, true)
  assert.deepEqual(manifest.snapshot.pauseTrim?.appliedCutIds, ['ptc_1_1700_3800'])
  assert.equal(manifest.snapshot.pauseTrim?.cuts[0]?.fromFrame, 51)
  assert.equal(manifest.snapshot.pauseTrim?.cuts[0]?.toFrame, 114)
  assert.ok(unpacked.srt.includes('00:00:02,233 --> 00:00:03,233'))
}

async function verifyOldRevisionExport(page: Page, services: PauseWebServices): Promise<string> {
  await page.getByTestId('editor-export-create').click()
  await expect(page.getByTestId('editor-export-record')).toHaveCount(1, { timeout: 90000 })
  const record = page.getByTestId('editor-export-record').first()
  await expect(record).toHaveAttribute('data-revision', '1')
  await expect(record.locator('[data-testid="editor-export-item"][data-status="ready"]')).toHaveCount(3, {
    timeout: 90000,
  })
  await expect(page.getByTestId('editor-export-notice')).toContainText('已生成导出记录（修订 1）')
  const exportId = await record.getAttribute('data-export-id')
  assert.ok(exportId, '导出记录应包含 data-export-id')
  const exported = await readPauseExportApi(services, exportId)
  assert.equal(exported.revision, 1)
  assert.equal(exported.summary.frameCount, 117)
  assert.equal(exported.summary.durationSeconds, 3.9)
  assert.equal(exported.summary.description, '替换首秒 · 缩短停顿 1 处 · 保留原音轨')
  assert.equal(exported.summary.pauseTrim?.enabled, true)
  assert.equal(exported.summary.pauseTrim?.appliedCutCount, 1)
  assert.equal(exported.summary.pauseTrim?.removedFrames, 63)
  assert.equal(exported.summary.pauseTrim?.outputFrameCount, 117)
  assert.equal(itemApiOf(exported, 'video').status, 'ready')
  const video = await downloadExportItem(page, record, 'video')
  assertDownloadMatches(exported, 'video', video)
  const probe = await probePauseRenderedVideo(video.bytes, {
    width: 360,
    height: 640,
    frames: 117,
    durationMin: 3.7,
    durationMax: 4.2,
  })
  assert.equal(probe.frames, 117)
  const subtitle = await downloadExportItem(page, record, 'subtitle')
  assertDownloadMatches(exported, 'subtitle', subtitle)
  const srt = subtitle.bytes.toString('utf8')
  assert.ok(srt.includes('00:00:02,233 --> 00:00:03,233'), `SRT 应映射字幕时间: ${srt}`)
  assert.ok(srt.includes('修订一：首秒替换字幕'), `SRT 应包含字幕文本: ${srt}`)
  await verifyOldRevisionPackage(page, record, exported)
  await pauseScreenshot(page, '12-export-old-trimmed-revision1.png')
  return exportId
}

export async function verifyOldRevisionReadableAndExportable(
  page: Page,
  services: PauseWebServices,
): Promise<{ firstExportId: string }> {
  await verifyOldRevisionView(page, services)
  const firstExportId = await verifyOldRevisionExport(page, services)
  return { firstExportId }
}

type ExportRecord = ReturnType<Page['getByTestId']>

async function verifyInitialExportRecord(
  page: Page,
  services: PauseWebServices,
  firstExportId: string,
): Promise<{ record: ExportRecord; exported: Awaited<ReturnType<typeof readPauseExportApi>> }> {
  await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-export-target')).toContainText('当前查看修订 0')
  await page.getByTestId('editor-export-create').click()
  await expect(page.getByTestId('editor-export-record')).toHaveCount(2, { timeout: 90000 })
  const record = page.getByTestId('editor-export-record').first()
  await expect(record).toHaveAttribute('data-revision', '0')
  await expect(record.locator('[data-testid="editor-export-item"][data-status="ready"]')).toHaveCount(3, {
    timeout: 90000,
  })
  const exportId = await record.getAttribute('data-export-id')
  assert.ok(exportId, '导出记录应包含 data-export-id')
  assert.notEqual(exportId, firstExportId)
  const exported = await readPauseExportApi(services, exportId)
  assert.equal(exported.revision, 0)
  assert.equal(exported.summary.frameCount, 180)
  assert.equal(exported.summary.durationSeconds, 6)
  assert.equal(exported.summary.description, '初版时间线 · 保留原音轨')
  assert.equal(exported.summary.pauseTrim?.enabled, false)
  assert.equal(exported.summary.pauseTrim?.appliedCutCount, 0)
  return { record, exported }
}

async function verifyInitialExportArtifacts(
  page: Page,
  record: ExportRecord,
  exported: Awaited<ReturnType<typeof readPauseExportApi>>,
): Promise<void> {
  const video = await downloadExportItem(page, record, 'video')
  assertDownloadMatches(exported, 'video', video)
  const probe = await probePauseRenderedVideo(video.bytes, {
    width: 360,
    height: 640,
    frames: 180,
    durationMin: 5.7,
    durationMax: 6.3,
  })
  assert.equal(probe.frames, 180)
  const subtitle = await downloadExportItem(page, record, 'subtitle')
  assertDownloadMatches(exported, 'subtitle', subtitle)
  const srt = subtitle.bytes.toString('utf8')
  assert.ok(srt.includes('00:00:04,333 --> 00:00:05,333'), `初版 SRT 时间异常: ${srt}`)
  assert.ok(srt.includes('初版字幕：保留原音轨'), `初版 SRT 缺少字幕文本: ${srt}`)
  const zip = await downloadExportItem(page, record, 'project')
  assertDownloadMatches(exported, 'project', zip)
  const unpacked = await readPauseProjectZip(zip.bytes)
  const manifest = unpacked.manifest as {
    project: { revision: number }
    snapshot: { pauseTrim?: { enabled: boolean; cuts: unknown[] } }
  }
  assert.equal(manifest.project.revision, 0)
  assert.equal(manifest.snapshot.pauseTrim?.enabled, false)
  assert.equal(manifest.snapshot.pauseTrim?.cuts.length, 0)
  assert.ok(unpacked.srt.includes('00:00:04,333 --> 00:00:05,333'))
}

export async function verifyInitialRevisionExportFullFilm(
  page: Page,
  services: PauseWebServices,
  firstExportId: string,
): Promise<void> {
  const { record, exported } = await verifyInitialExportRecord(page, services, firstExportId)
  await verifyInitialExportArtifacts(page, record, exported)
  await expect(page.locator('[data-testid="editor-export-record"]')).toHaveCount(2)
  const firstExport = await readPauseExportApi(services, firstExportId)
  assert.equal(firstExport.revision, 1)
  assert.equal(firstExport.summary.frameCount, 117)
  await pauseScreenshot(page, '13-export-initial-revision0-full.png')
}
