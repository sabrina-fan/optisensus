import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { initializeRevisionZero, openEditor, waitReadyPreview } from './cy-001-editor-flow.mts'
import { soundScreenshot, type SoundWebServices } from './sound-web-services.mts'

export type ExportFacts = {
  id: string
  sha: string
  bytes: string
  foleyDb: number
  voiceToBedDb: number
  musicSamples: number
}

export function exportItem(page: Page, exportId: string) {
  return page.locator(`[data-testid="editor-sound-export-item"][data-export-id="${exportId}"]`)
}

export async function waitSoundReady(page: Page): Promise<void> {
  await expect(page.getByTestId('editor-sound-panel')).toBeVisible({ timeout: 20000 })
  await expect(page.getByTestId('editor-sound-loading')).toHaveCount(0, { timeout: 20000 })
  await expect(page.getByTestId('editor-sound-profile')).toBeVisible()
}

export async function soundExportCount(page: Page): Promise<number> {
  return page.getByTestId('editor-sound-export-item').count()
}

export async function waitExportCreated(page: Page, count: number): Promise<void> {
  await expect(page.getByTestId('editor-sound-export-item')).toHaveCount(count, { timeout: 30000 })
  await expect(page.getByTestId('editor-sound-notice')).toContainText('已导出混音', {
    timeout: 30000,
  })
}

export async function waitSaveDone(page: Page, revision: number): Promise<void> {
  await expect(page.getByTestId('editor-sound-notice')).toContainText(`已保存音效修订 ${revision}`, {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute(
    'data-current-revision',
    String(revision),
  )
}

async function soundVideoState(page: Page) {
  return page.getByTestId('editor-sound-export-video').evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
      currentTime: element.currentTime,
      src: element.currentSrc,
    }
  })
}

export async function assertExportVideoPlayable(page: Page): Promise<void> {
  const video = page.getByTestId('editor-sound-export-video')
  await expect
    .poll(async () => (await soundVideoState(page)).readyState, { timeout: 20000 })
    .toBeGreaterThanOrEqual(2)
  const initial = await soundVideoState(page)
  assert.equal(initial.width, 320)
  assert.equal(initial.height, 180)
  assert.equal(initial.error, null)
  assert.ok(initial.duration > 1.5 && initial.duration < 2.5, `实际时长=${initial.duration}`)
  assert.ok(initial.src.length > 0, '导出播放器应使用播放授权地址')
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = false
    element.currentTime = 0
    element.volume = 1
    await element.play()
  })
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), { timeout: 5000 })
    .toBeGreaterThan(0.05)
  await video.evaluate((node) => (node as HTMLVideoElement).pause())
}

async function soundAction(page: Page, actionId: string) {
  return page.locator(`[data-testid="editor-sound-action"][data-action-id="${actionId}"]`)
}

async function cueIds(page: Page): Promise<string[]> {
  return page
    .getByTestId('editor-sound-cue')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-action-id') ?? ''))
}

async function verifyNaturalPlan(page: Page): Promise<void> {
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-profile', 'natural')
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-current-revision', '')
  await expect(page.getByTestId('editor-sound-music')).toHaveAttribute('data-music-id', 'studio-calm')
  await expect(page.getByTestId('editor-sound-music')).toHaveAttribute('data-samples', '96000')
  await expect(page.getByTestId('editor-sound-music')).toHaveAttribute('data-duration-seconds', '2')
  await expect(page.getByTestId('editor-sound-shot')).toHaveCount(2)
  await expect(page.getByTestId('editor-sound-action')).toHaveCount(4)
  assert.deepEqual(await cueIds(page), ['act-0-1', 'act-0-2', 'act-1-1', 'act-1-2'])
  await expect(page.getByTestId('editor-sound-cue').nth(0)).toHaveAttribute('data-sample-start', '9600')
  await expect(page.getByTestId('editor-sound-cue').nth(1)).toHaveAttribute('data-sample-start', '28800')
  await expect(page.getByTestId('editor-sound-cue').nth(2)).toHaveAttribute('data-sample-start', '57600')
  await expect(page.getByTestId('editor-sound-cue').nth(3)).toHaveAttribute('data-sample-start', '76800')
  await expect(page.getByTestId('editor-sound-counts')).toContainText('4 个动作 · 生效 4 个音效')
  await expect(page.getByTestId('editor-sound-external-empty')).toBeVisible()
}

export async function openSoundEditor(page: Page, services: SoundWebServices): Promise<void> {
  await openEditor(page, services)
  await initializeRevisionZero(page)
  await waitReadyPreview(page)
  await waitSoundReady(page)
  await verifyNaturalPlan(page)
  await soundScreenshot(page, '01-natural-plan.png')
}

async function verifyNaturalExport(page: Page, exportId: string): Promise<ExportFacts> {
  const item = exportItem(page, exportId)
  await expect(item).toHaveAttribute('data-profile', 'natural')
  await expect(item).toHaveAttribute('data-cue-count', '4')
  await expect(item).toHaveAttribute('data-ok', 'true')
  await expect(item).toHaveAttribute('data-voice-preserved', 'true')
  await expect(item).toHaveAttribute('data-music-present', 'true')
  await expect(item).toHaveAttribute('data-music-samples', '96000')
  await expect(item).toHaveAttribute('data-muted-shots', '')
  const sha = (await item.getAttribute('data-output-sha256')) ?? ''
  const bytes = (await item.getAttribute('data-output-bytes')) ?? ''
  assert.match(sha, /^[a-f0-9]{64}$/u)
  assert.ok(Number(bytes) > 0)
  const foleyDb = Number(await item.getAttribute('data-foley-rms-db'))
  const voiceToBedDb = Number(await item.getAttribute('data-voice-to-bed-db'))
  assert.ok(Number.isFinite(foleyDb) && Number.isFinite(voiceToBedDb))
  assert.ok(voiceToBedDb >= 6, `口播与伴奏差值为 ${voiceToBedDb}dB，应不低于 6dB`)
  await expect(page.getByTestId('editor-sound-export-output')).toHaveAttribute('data-video-frame-count', '60')
  await expect(page.getByTestId('editor-sound-export-output')).toHaveAttribute(
    'data-audio-sample-rate',
    '48000',
  )
  await expect(page.getByTestId('editor-sound-export-mix')).toHaveAttribute('data-voice-preserved', 'true')
  await assertExportVideoPlayable(page)
  await page.getByTestId('editor-sound-verify').click()
  await expect(page.getByTestId('editor-sound-notice')).toContainText('复核通过', { timeout: 20000 })
  const verification = page.getByTestId('editor-sound-export-verification')
  await expect(verification).toHaveAttribute('data-ok', 'true')
  const passed = await verification.getAttribute('data-passed-count')
  const total = await verification.getAttribute('data-check-count')
  assert.equal(passed, total)
  return { id: exportId, sha, bytes, foleyDb, voiceToBedDb, musicSamples: 96000 }
}

export async function saveNaturalAndExport(page: Page): Promise<ExportFacts> {
  await page.getByTestId('editor-sound-save').click()
  await waitSaveDone(page, 1)
  await expect(page.getByTestId('editor-sound-revision-item')).toHaveCount(1)
  const revision = page.locator('[data-testid="editor-sound-revision-item"][data-revision="1"]')
  await expect(revision).toHaveAttribute('data-profile', 'natural')
  await expect(revision).toHaveAttribute('data-cue-count', '4')
  await page.getByTestId('editor-sound-export').click()
  await waitExportCreated(page, 1)
  await soundScreenshot(page, '02-natural-export.png')
  const exportId =
    (await page.getByTestId('editor-sound-export-item').first().getAttribute('data-export-id')) ?? ''
  const facts = await verifyNaturalExport(page, exportId)
  await soundScreenshot(page, '03-natural-playback-verified.png')
  return facts
}

export async function muteFirstShotPage(page: Page): Promise<void> {
  const toggle = page.locator('[data-testid="editor-sound-shot-toggle"][data-shot-index="0"]')
  await toggle.check()
  await expect(page.locator('[data-testid="editor-sound-shot"][data-shot-index="0"]')).toHaveAttribute(
    'data-muted',
    'true',
  )
  assert.deepEqual(await cueIds(page), ['act-1-1', 'act-1-2'])
  await expect(await soundAction(page, 'act-0-1')).toHaveAttribute('data-active', 'false')
  await expect(await soundAction(page, 'act-0-2')).toHaveAttribute('data-active', 'false')
  await expect(await soundAction(page, 'act-1-1')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('editor-sound-counts')).toContainText(
    '4 个动作 · 生效 2 个音效 · 关闭镜头 镜头 1',
  )
  await soundScreenshot(page, '04-first-shot-muted-plan.png')
}

export async function saveFirstShotMutedAndExport(page: Page): Promise<ExportFacts> {
  await page.getByTestId('editor-sound-save').click()
  await waitSaveDone(page, 2)
  const revision = page.locator('[data-testid="editor-sound-revision-item"][data-revision="2"]')
  await expect(revision).toHaveAttribute('data-muted-shots', '0')
  await expect(revision).toHaveAttribute('data-cue-count', '2')
  await expect(page.locator('[data-testid="editor-sound-revision-item"][data-revision="1"]')).toHaveAttribute(
    'data-active',
    'false',
  )
  await page.getByTestId('editor-sound-export').click()
  await waitExportCreated(page, 2)
  const items = page.getByTestId('editor-sound-export-item')
  const last = items.nth(1)
  await expect(last).toHaveAttribute('data-revision', '2')
  await expect(last).toHaveAttribute('data-muted-shots', '0')
  await expect(last).toHaveAttribute('data-cue-count', '2')
  await expect(last).toHaveAttribute('data-ok', 'true')
  await expect(last).toHaveAttribute('data-voice-preserved', 'true')
  await expect(last).toHaveAttribute('data-music-present', 'true')
  const id = (await last.getAttribute('data-export-id')) ?? ''
  await soundScreenshot(page, '05-first-shot-muted-export.png')
  return {
    id,
    sha: (await last.getAttribute('data-output-sha256')) ?? '',
    bytes: (await last.getAttribute('data-output-bytes')) ?? '',
    foleyDb: Number(await last.getAttribute('data-foley-rms-db')),
    voiceToBedDb: Number(await last.getAttribute('data-voice-to-bed-db')),
    musicSamples: Number(await last.getAttribute('data-music-samples')),
  }
}

export async function verifyFirstShotCompare(page: Page, leftId: string, rightId: string): Promise<void> {
  await page.getByTestId('editor-sound-compare-left').selectOption(leftId)
  await page.getByTestId('editor-sound-compare-right').selectOption(rightId)
  await page.getByTestId('editor-sound-compare-run').click()
  const result = page.getByTestId('editor-sound-compare')
  await expect(result).toBeVisible({ timeout: 20000 })
  await expect(result).toHaveAttribute('data-ok', 'true')
  await expect(result).toHaveAttribute('data-left-export-id', leftId)
  await expect(result).toHaveAttribute('data-right-export-id', rightId)
  await expect(result).toHaveAttribute('data-left-revision', '1')
  await expect(result).toHaveAttribute('data-right-revision', '2')
  await expect(result).toHaveAttribute('data-video-frames-equal', 'true')
  await expect(result).toHaveAttribute('data-timestamps-equal', 'true')
  await expect(result).toHaveAttribute('data-pixels-equal', 'true')
  await expect(result).toHaveAttribute('data-identical', 'false')
  await expect(result).toHaveAttribute('data-diff-localized', 'true')
  await expect(result).toHaveAttribute('data-dominant-shot', '0')
  await expect(result).toHaveAttribute('data-changed-shots', '0,1')
  await expect(result).toHaveAttribute('data-voice-preserved', 'true')
  await expect(result).toHaveAttribute('data-music-present', 'true')
  await expect(result).toHaveAttribute('data-licenses-approved', 'true')
  await expect(page.getByTestId('editor-sound-compare-check')).toHaveCount(7)
  for (const check of await page.getByTestId('editor-sound-compare-check').all()) {
    await expect(check).toHaveAttribute('data-passed', 'true')
  }
  const shots = page.getByTestId('editor-sound-compare-shot')
  await expect(shots).toHaveCount(2)
  assert.ok(Number(await shots.nth(0).getAttribute('data-diff-fraction')) > 0.9)
  assert.ok(Number(await shots.nth(1).getAttribute('data-correlation')) > 0.99)
  assert.ok(Number(await shots.nth(1).getAttribute('data-diff-fraction')) < 0.05)
  await soundScreenshot(page, '06-compare-first-shot-muted.png')
}

export async function reopenAndCheckRetained(page: Page): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('editor-history-panel')).toBeVisible({ timeout: 20000 })
  await waitSoundReady(page)
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-current-revision', '2')
  await expect(page.getByTestId('editor-sound-profile')).toHaveValue('natural')
  const toggle = page.locator('[data-testid="editor-sound-shot-toggle"][data-shot-index="0"]')
  await expect(toggle).toBeChecked()
  assert.deepEqual(await cueIds(page), ['act-1-1', 'act-1-2'])
  await expect(page.getByTestId('editor-sound-revision-item')).toHaveCount(2)
  await expect(page.getByTestId('editor-sound-export-item')).toHaveCount(2)
  await soundScreenshot(page, '07-reopened-first-shot-muted.png')
}

export async function reexportAndVerifyDeterministic(page: Page, muted: ExportFacts): Promise<string> {
  await page.getByTestId('editor-sound-export').click()
  await waitExportCreated(page, 3)
  const item = page.getByTestId('editor-sound-export-item').nth(2)
  await expect(item).toHaveAttribute('data-revision', '2')
  await expect(item).toHaveAttribute('data-muted-shots', '0')
  await expect(item).toHaveAttribute('data-output-sha256', muted.sha)
  await expect(item).toHaveAttribute('data-output-bytes', muted.bytes)
  const reexportId = (await item.getAttribute('data-export-id')) ?? ''
  await page.getByTestId('editor-sound-compare-left').selectOption(muted.id)
  await page.getByTestId('editor-sound-compare-right').selectOption(reexportId)
  await page.getByTestId('editor-sound-compare-run').click()
  const result = page.getByTestId('editor-sound-compare')
  await expect(result).toHaveAttribute('data-ok', 'true', { timeout: 20000 })
  await expect(result).toHaveAttribute('data-identical', 'true')
  await expect(result).toHaveAttribute('data-diff-localized', 'true')
  await expect(result).toHaveAttribute('data-dominant-shot', '')
  await expect(result).toHaveAttribute('data-changed-shots', '')
  await expect(result).toHaveAttribute('data-voice-preserved', 'true')
  await expect(result).toHaveAttribute('data-music-present', 'true')
  await soundScreenshot(page, '08-reexport-identical.png')
  return reexportId
}
