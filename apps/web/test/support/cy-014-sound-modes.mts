import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  assertExportVideoPlayable,
  exportItem,
  soundExportCount,
  waitExportCreated,
  waitSaveDone,
  waitSoundReady,
  type ExportFacts,
} from './cy-014-sound-core.mts'
import { readExternalSoundState, soundScreenshot, type SoundWebServices } from './sound-web-services.mts'

async function cueIdsOf(page: Page): Promise<string[]> {
  return page
    .getByTestId('editor-sound-cue')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-action-id') ?? ''))
}

async function cueGainsOf(page: Page): Promise<string[]> {
  return page
    .getByTestId('editor-sound-cue')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-gain-db') ?? ''))
}

async function prepareSoftPlan(page: Page): Promise<void> {
  const toggle = page.locator('[data-testid="editor-sound-shot-toggle"][data-shot-index="0"]')
  await toggle.uncheck()
  await page.getByTestId('editor-sound-profile').selectOption('soft')
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-profile', 'soft')
  assert.deepEqual(await cueIdsOf(page), ['act-0-1', 'act-1-1'])
  assert.deepEqual(await cueGainsOf(page), ['-14.5', '-14.5'])
  await expect(page.locator('[data-testid="editor-sound-action"][data-action-id="act-0-2"]')).toHaveAttribute(
    'data-active',
    'false',
  )
  await expect(page.locator('[data-testid="editor-sound-action"][data-action-id="act-1-2"]')).toHaveAttribute(
    'data-active',
    'false',
  )
  await expect(page.getByTestId('editor-sound-counts')).toContainText(
    '4 个动作 · 生效 2 个音效 · 关闭镜头 无',
  )
  await soundScreenshot(page, '09-soft-plan.png')
}

export async function saveSoftAndPlay(page: Page, natural: ExportFacts): Promise<ExportFacts> {
  await prepareSoftPlan(page)
  await page.getByTestId('editor-sound-save').click()
  await waitSaveDone(page, 3)
  const revision = page.locator('[data-testid="editor-sound-revision-item"][data-revision="3"]')
  await expect(revision).toHaveAttribute('data-profile', 'soft')
  await expect(revision).toHaveAttribute('data-cue-count', '2')
  await page.getByTestId('editor-sound-export').click()
  await waitExportCreated(page, 4)
  const item = page.getByTestId('editor-sound-export-item').nth(3)
  await expect(item).toHaveAttribute('data-profile', 'soft')
  await expect(item).toHaveAttribute('data-cue-count', '2')
  await expect(item).toHaveAttribute('data-ok', 'true')
  await expect(item).toHaveAttribute('data-voice-preserved', 'true')
  await expect(item).toHaveAttribute('data-music-present', 'true')
  const voiceToBed = Number(await item.getAttribute('data-voice-to-bed-db'))
  const foleyDb = Number(await item.getAttribute('data-foley-rms-db'))
  assert.ok(voiceToBed >= 6, `轻柔模式口播与伴奏差值为 ${voiceToBed}dB`)
  assert.ok(foleyDb < natural.foleyDb - 4, `轻柔音效应更低：${foleyDb} vs ${natural.foleyDb}`)
  await expect(page.getByTestId('editor-sound-mix-cue')).toHaveCount(2)
  await assertExportVideoPlayable(page)
  await soundScreenshot(page, '10-soft-playback.png')
  return {
    id: (await item.getAttribute('data-export-id')) ?? '',
    sha: (await item.getAttribute('data-output-sha256')) ?? '',
    bytes: (await item.getAttribute('data-output-bytes')) ?? '',
    foleyDb,
    voiceToBedDb: voiceToBed,
    musicSamples: Number(await item.getAttribute('data-music-samples')),
  }
}

export async function saveOffAndCompare(
  page: Page,
  natural: ExportFacts,
  soft: ExportFacts,
): Promise<string> {
  await page.getByTestId('editor-sound-profile').selectOption('off')
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-profile', 'off')
  await expect(page.getByTestId('editor-sound-cues-empty')).toBeVisible()
  await expect(page.getByTestId('editor-sound-counts')).toContainText('4 个动作 · 生效 0 个音效')
  await expect(page.getByTestId('editor-sound-music')).toHaveAttribute('data-samples', '96000')
  await soundScreenshot(page, '11-off-plan.png')
  await page.getByTestId('editor-sound-save').click()
  await waitSaveDone(page, 4)
  const revision = page.locator('[data-testid="editor-sound-revision-item"][data-revision="4"]')
  await expect(revision).toHaveAttribute('data-profile', 'off')
  await expect(revision).toHaveAttribute('data-cue-count', '0')
  await page.getByTestId('editor-sound-export').click()
  await waitExportCreated(page, 5)
  const item = page.getByTestId('editor-sound-export-item').nth(4)
  await expect(item).toHaveAttribute('data-profile', 'off')
  await expect(item).toHaveAttribute('data-cue-count', '0')
  await expect(item).toHaveAttribute('data-ok', 'true')
  await expect(item).toHaveAttribute('data-voice-preserved', 'true')
  await expect(item).toHaveAttribute('data-music-present', 'true')
  const mix = page.getByTestId('editor-sound-export-mix')
  await expect(mix).toHaveAttribute('data-foley-present', 'false')
  await expect(mix).toHaveAttribute('data-voice-preserved', 'true')
  await expect(mix).toHaveAttribute('data-music-present', 'true')
  await expect(mix).toHaveAttribute('data-music-samples', '96000')
  assert.ok(Number(await mix.getAttribute('data-voice-samples')) >= 96000)
  await expect(page.getByTestId('editor-sound-mix-cues-empty')).toBeVisible()
  await assertExportVideoPlayable(page)
  await soundScreenshot(page, '12-off-export.png')
  const offId = (await item.getAttribute('data-export-id')) ?? ''
  await page.getByTestId('editor-sound-compare-left').selectOption(natural.id)
  await page.getByTestId('editor-sound-compare-right').selectOption(offId)
  await page.getByTestId('editor-sound-compare-run').click()
  const result = page.getByTestId('editor-sound-compare')
  await expect(result).toHaveAttribute('data-ok', 'true', { timeout: 20000 })
  await expect(result).toHaveAttribute('data-video-frames-equal', 'true')
  await expect(result).toHaveAttribute('data-timestamps-equal', 'true')
  await expect(result).toHaveAttribute('data-pixels-equal', 'true')
  await expect(result).toHaveAttribute('data-identical', 'false')
  await expect(result).toHaveAttribute('data-diff-localized', 'false')
  await expect(result).toHaveAttribute('data-changed-shots', '0,1')
  await expect(result).toHaveAttribute('data-voice-preserved', 'true')
  await expect(result).toHaveAttribute('data-music-present', 'true')
  await soundScreenshot(page, '13-compare-natural-off.png')
  assert.ok(soft.voiceToBedDb >= 6)
  return offId
}

async function addUnlicensedExternal(page: Page, services: SoundWebServices): Promise<void> {
  await page.getByTestId('editor-sound-profile').selectOption('natural')
  await expect(page.getByTestId('editor-sound-cue')).toHaveCount(4)
  await page.getByTestId('editor-sound-external-action').selectOption('act-1-2')
  await page
    .getByTestId('editor-sound-external-asset')
    .selectOption(`${services.audioAssetId}:${services.audioVersionId}`)
  await page.getByTestId('editor-sound-external-source').fill('合成外部音效库')
  await page.getByTestId('editor-sound-external-license').selectOption('UNLICENSED')
  await page.getByTestId('editor-sound-external-author').fill('测试作者')
  await page.getByTestId('editor-sound-external-add').click()
  const external = page.getByTestId('editor-sound-external-item')
  await expect(external).toHaveCount(1)
  await expect(external).toHaveAttribute('data-license', 'UNLICENSED')
  await expect(external).toHaveAttribute('data-action-id', 'act-1-2')
  await expect(external).toHaveAttribute('data-file-name', 'external-sfx.wav')
  await expect(page.locator('[data-testid="editor-sound-action"][data-action-id="act-1-2"]')).toHaveAttribute(
    'data-builtin',
    'false',
  )
}

export async function rejectUnlicensedExternal(page: Page, services: SoundWebServices): Promise<void> {
  await addUnlicensedExternal(page, services)
  const stateBefore = await readExternalSoundState(services)
  assert.equal(stateBefore.currentRevision, 4)
  assert.equal(stateBefore.revisions.length, 4)
  const exportsBefore = stateBefore.exports.length
  const requestsBefore = services.platform.requests.length
  await page.getByTestId('editor-sound-save').click()
  const error = page.getByTestId('editor-sound-error')
  await expect(error).toBeVisible({ timeout: 15000 })
  await expect(error).toContainText('未获授权')
  await expect(error).toContainText('SOUND_LICENSE_REJECTED')
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-current-revision', '4')
  await expect(page.getByTestId('editor-sound-revision-item')).toHaveCount(4)
  assert.equal(await soundExportCount(page), 5)
  assert.equal(services.platform.requests.length, requestsBefore)
  const stateAfter = await readExternalSoundState(services)
  assert.equal(stateAfter.currentRevision, 4)
  assert.equal(stateAfter.revisions.length, 4)
  assert.equal(stateAfter.exports.length, exportsBefore)
  assert.equal(JSON.stringify(stateAfter).includes('UNLICENSED'), false)
  await soundScreenshot(page, '14-unlicensed-rejected.png')
}

export async function approveExternalAndExport(page: Page): Promise<string> {
  const external = page.getByTestId('editor-sound-external-item')
  await external.getByTestId('editor-sound-external-item-license').selectOption('CC-BY-4.0')
  await expect(external).toHaveAttribute('data-license', 'CC-BY-4.0')
  await page.getByTestId('editor-sound-save').click()
  await waitSaveDone(page, 5)
  await expect(page.getByTestId('editor-sound-error')).toHaveCount(0)
  const revision = page.locator('[data-testid="editor-sound-revision-item"][data-revision="5"]')
  await expect(revision).toHaveAttribute('data-profile', 'natural')
  await expect(revision).toHaveAttribute('data-cue-count', '4')
  await expect(revision).toHaveAttribute('data-external-count', '1')
  const action = page.locator('[data-testid="editor-sound-action"][data-action-id="act-1-2"]')
  await expect(action).toHaveAttribute('data-builtin', 'false')
  await expect(action).toHaveAttribute('data-license', 'CC-BY-4.0')
  await expect(action).toHaveAttribute('data-source', '合成外部音效库')
  await page.getByTestId('editor-sound-export').click()
  await waitExportCreated(page, 6)
  const item = page.getByTestId('editor-sound-export-item').nth(5)
  await expect(item).toHaveAttribute('data-profile', 'natural')
  await expect(item).toHaveAttribute('data-cue-count', '4')
  await expect(item).toHaveAttribute('data-ok', 'true')
  const exportId = (await item.getAttribute('data-export-id')) ?? ''
  const cue = page.locator('[data-testid="editor-sound-mix-cue"][data-action-id="act-1-2"]')
  await expect(cue).toHaveAttribute('data-builtin', 'false')
  await expect(cue).toHaveAttribute('data-license', 'CC-BY-4.0')
  await expect(cue).toHaveAttribute('data-source', '合成外部音效库')
  assert.ok(Number(await cue.getAttribute('data-rendered-samples')) > 0)
  await assertExportVideoPlayable(page)
  await soundScreenshot(page, '15-licensed-external-export.png')
  return exportId
}

export async function reopenAndCheckExternal(page: Page, exportId: string): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('editor-history-panel')).toBeVisible({ timeout: 20000 })
  await waitSoundReady(page)
  await expect(page.getByTestId('editor-sound-panel')).toHaveAttribute('data-current-revision', '5')
  await expect(page.getByTestId('editor-sound-profile')).toHaveValue('natural')
  const external = page.getByTestId('editor-sound-external-item')
  await expect(external).toHaveCount(1)
  await expect(external).toHaveAttribute('data-license', 'CC-BY-4.0')
  await expect(external).toHaveAttribute('data-source', '合成外部音效库')
  await expect(external).toHaveAttribute('data-action-id', 'act-1-2')
  const action = page.locator('[data-testid="editor-sound-action"][data-action-id="act-1-2"]')
  await expect(action).toHaveAttribute('data-builtin', 'false')
  await expect(action).toHaveAttribute('data-license', 'CC-BY-4.0')
  await expect(page.locator('[data-testid="editor-sound-revision-item"][data-revision="5"]')).toHaveAttribute(
    'data-active',
    'true',
  )
  await expect(exportItem(page, exportId)).toHaveCount(1)
  await soundScreenshot(page, '16-reopened-external.png')
}
