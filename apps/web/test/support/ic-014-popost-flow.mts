import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { PopostRuntime } from './ic-014-popost-runtime.mts'
import {
  capturePopostScreenshot,
  createPopostThroughUi,
  fetchPopostGrant,
  fillPopostName,
  generatePopostPreview,
  openPopostPage,
  renderPopostThroughUi,
  requestPopostGrant,
  savePopostVersion,
  selectPopostEngine,
  selectPopostRender,
  setPopostSceneField,
} from './ic-014-popost-ui.mts'
import { verifyVideoExport } from './ic-014-popost-verify.mts'
import { sha256Hex } from '../../../api/test/support/popost-fixtures.mts'

const MIX_NAME = '混合旁白工程'
const DEFAULT_NARRATION = '收束。第二镜自动旁白'
const NEW_NARRATION = '改换旁白后的新句子'

type StoredRender = {
  renderId: string
  sha256: string
  bytes: Buffer
  snapshotDigest: string
}

async function assertEnginePanels(page: Page): Promise<void> {
  const items = page.getByTestId('popost-engine-item')
  await expect(items).toHaveCount(2)
  const self = page.locator('[data-testid="popost-engine-item"][data-engine="self"]')
  await expect(self).toHaveAttribute('data-approved', 'true')
  await expect(self).toHaveAttribute('data-internal-only', 'false')
  await expect(self).toContainText('可用于对外多租户')
  const internal = page.locator('[data-testid="popost-engine-item"][data-engine="internal-popost"]')
  await expect(internal).toHaveAttribute('data-approved', 'true')
  await expect(internal).toHaveAttribute('data-internal-only', 'true')
  await expect(internal).toContainText('仅单组织内部')
}

async function configureMixDraft(page: Page, runtime: PopostRuntime): Promise<void> {
  await expect(page.getByTestId('popost-voice-enabled')).toBeChecked()
  await expect(page.getByTestId('popost-voice-input')).toHaveValue('authorized-voice-a')
  await expect(page.getByTestId('popost-profilekey-input')).toHaveValue('synthesis-default')
  await fillPopostName(page, MIX_NAME)
  await page.getByTestId('popost-width-input').fill('180')
  await page.getByTestId('popost-height-input').fill('320')
  await expect(page.getByTestId('popost-scene-item')).toHaveCount(2)
  await setPopostSceneField(page, 0, 'visual', runtime.media.visualVersionId)
  await setPopostSceneField(page, 0, 'audio', runtime.media.uploadedAudioVersionId)
}

async function assertInternalPreview(page: Page): Promise<void> {
  const panel = page.getByTestId('popost-manifest-panel')
  await expect(panel).toHaveAttribute('data-kind', 'preview')
  await expect(panel).toHaveAttribute('data-engine', 'internal-popost')
  await expect(panel).toHaveAttribute('data-frames', '76')
  await expect(panel).toHaveAttribute('data-duration', '2.533')
  await expect(page.getByTestId('popost-fact-format')).toContainText('optisensus.popost-preview@1')
  await expect(page.getByTestId('popost-fact-format')).toContainText('预览')
  await expect(page.getByTestId('popost-fact-engine')).toContainText('内部许可适配')
  await expect(page.getByTestId('popost-fact-name')).toHaveText(MIX_NAME)
  await expect(page.getByTestId('popost-fact-duration')).toContainText('2.533 秒 · 76 帧')
  await expect(page.getByTestId('popost-fact-fonts')).toContainText('Noto Sans CJK SC · OFL-1.1')
  await expect(page.getByTestId('popost-fact-license')).toContainText('仅单组织内部验证')
  await expect(page.getByTestId('popost-fact-checks')).toHaveText('全部检查项通过')
  const scenes = page.getByTestId('popost-manifest-scene')
  await expect(scenes).toHaveCount(2)
  await expect(scenes.nth(0)).toHaveAttribute('data-voice-source', 'uploaded')
  await expect(scenes.nth(0)).toHaveAttribute('data-frames', '30')
  await expect(scenes.nth(1)).toHaveAttribute('data-voice-source', 'synthesized')
  await expect(scenes.nth(1)).toHaveAttribute('data-frames', '46')
  await expect(scenes.nth(1)).toContainText(`合成文本：${DEFAULT_NARRATION}`)
  await expect(scenes.nth(0)).toContainText('开场')
  await expect(scenes.nth(1)).toContainText('收束')
  await expect(scenes.nth(0)).toContainText('上传配音（保留原音轨）')
}

async function assertRenderItem(
  page: Page,
  renderId: string,
  expected: { version: number; engine: string },
): Promise<{ sha256: string; snapshotDigest: string }> {
  const item = page.locator(`[data-testid="popost-render-item"][data-render-id="${renderId}"]`)
  await expect(item).toBeVisible()
  await expect(item).toHaveAttribute('data-kind', 'render')
  await expect(item).toHaveAttribute('data-status', 'succeeded')
  await expect(item).toHaveAttribute('data-engine', expected.engine)
  await expect(item).toHaveAttribute('data-version', String(expected.version))
  await expect(item).toHaveAttribute('data-attempt', '1')
  const sha256 = await item.getAttribute('data-output-sha')
  const snapshotDigest = await item.getAttribute('data-snapshot-digest')
  assert.match(sha256 ?? '', /^[a-f0-9]{64}$/u)
  assert.match(snapshotDigest ?? '', /^[a-f0-9]{64}$/u)
  return { sha256: sha256!, snapshotDigest: snapshotDigest! }
}

export async function renderAndDownload(
  page: Page,
  runtime: PopostRuntime,
  expected: {
    version: number
    engine: 'self' | 'internal-popost'
    narrationText: string
    sceneNarration: string | null
    name: string
  },
): Promise<StoredRender> {
  const renderId = await renderPopostThroughUi(page)
  const stored = await assertRenderItem(page, renderId, expected)
  const panel = page.getByTestId('popost-manifest-panel')
  await expect(panel).toHaveAttribute('data-render-id', renderId)
  await expect(panel).toHaveAttribute('data-kind', 'render')
  await expect(panel).toHaveAttribute('data-engine', expected.engine)
  await expect(panel).toHaveAttribute('data-frames', '76')
  await expect(panel).toHaveAttribute('data-duration', '2.533')
  await expect(panel).toHaveAttribute('data-output-sha', stored.sha256.slice(0, 16))
  await expect(page.getByTestId('popost-fact-format')).toContainText('optisensus.popost-export@1')
  await expect(page.getByTestId('popost-fact-duration')).toContainText('2.533 秒 · 76 帧')
  await expect(page.getByTestId('popost-fact-checks')).toHaveText('全部检查项通过')
  await expect(page.getByTestId('popost-fact-media')).toContainText(
    'movie.mp4 · 76 帧 / 2.533s · aac 48000Hz 2ch',
  )
  await expect(page.getByTestId('popost-manifest-scene').nth(1)).toContainText(
    `合成文本：${expected.narrationText}`,
  )
  const grantUrl = await requestPopostGrant(page, renderId)
  await expect(page.getByTestId('popost-grant-digest')).toContainText(stored.sha256.slice(0, 20))
  const bytes = await fetchPopostGrant(grantUrl)
  assert.equal(sha256Hex(bytes), stored.sha256)
  verifyVideoExport(bytes, {
    name: expected.name,
    engine: expected.engine,
    narrationText: expected.narrationText,
    sceneNarration: expected.sceneNarration,
    uploadedVersionId: runtime.media.uploadedAudioVersionId,
    visualVersionId: runtime.media.visualVersionId,
    synthVersionId: runtime.media.synthVersionId,
  })
  return { renderId, bytes, ...stored }
}

async function runFirstRender(page: Page, runtime: PopostRuntime): Promise<StoredRender> {
  await openPopostPage(page, runtime)
  await assertEnginePanels(page)
  await configureMixDraft(page, runtime)
  await createPopostThroughUi(page, MIX_NAME)
  await expect(page.getByTestId('popost-version-item')).toHaveCount(1)
  await capturePopostScreenshot(page, '01-editor.png')
  await selectPopostEngine(page, 'internal-popost')
  await ensureInternalNotice(page)
  await generatePopostPreview(page)
  await assertInternalPreview(page)
  await capturePopostScreenshot(page, '02-internal-preview.png')
  const stored = await renderAndDownload(page, runtime, {
    version: 1,
    engine: 'internal-popost',
    narrationText: DEFAULT_NARRATION,
    sceneNarration: null,
    name: MIX_NAME,
  })
  await expect(page.getByTestId('popost-fact-engine')).toContainText('内部许可适配')
  await expect(page.getByTestId('popost-fact-license')).toContainText('仅单组织内部验证')
  await expect(page.getByTestId('popost-fact-versions')).toContainText('optisensus-render-sandbox@1')
  await capturePopostScreenshot(page, '03-render-manifest.png')
  return stored
}

async function ensureInternalNotice(page: Page): Promise<void> {
  const active = page.getByTestId('popost-engine-active-license')
  await expect(active).toContainText('许可已放行')
  await expect(active).toContainText('仅单组织内部')
  await expect(active).toContainText('internal-popost')
}

async function rerenderWithNewNarration(
  page: Page,
  runtime: PopostRuntime,
  old: StoredRender,
): Promise<StoredRender> {
  await setPopostSceneField(page, 1, 'narration', NEW_NARRATION)
  await savePopostVersion(page, 2)
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  const updated = await renderAndDownload(page, runtime, {
    version: 2,
    engine: 'internal-popost',
    narrationText: NEW_NARRATION,
    sceneNarration: NEW_NARRATION,
    name: MIX_NAME,
  })
  assert.notEqual(updated.renderId, old.renderId)
  assert.notEqual(updated.sha256, old.sha256)
  assert.notEqual(updated.snapshotDigest, old.snapshotDigest)
  await expect(page.getByTestId('popost-manifest-scene').nth(1)).not.toContainText(DEFAULT_NARRATION)
  await capturePopostScreenshot(page, '04-rerender-new.png')
  return updated
}

async function assertOldRenderIntact(page: Page, old: StoredRender): Promise<void> {
  await selectPopostRender(page, old.renderId)
  const panel = page.getByTestId('popost-manifest-panel')
  await expect(panel).toHaveAttribute('data-output-sha', old.sha256.slice(0, 16))
  await expect(page.getByTestId('popost-fact-duration')).toContainText('2.533 秒 · 76 帧')
  await expect(page.getByTestId('popost-manifest-scene').nth(1)).toContainText(
    `合成文本：${DEFAULT_NARRATION}`,
  )
  await expect(page.getByTestId('popost-version-item')).toHaveCount(2)
  const oldItem = page.locator(`[data-testid="popost-render-item"][data-render-id="${old.renderId}"]`)
  await expect(oldItem).toHaveAttribute('data-output-sha', old.sha256)
  await expect(oldItem).toHaveAttribute('data-version', '1')
  const oldUrl = await requestPopostGrant(page, old.renderId)
  const oldBytes = await fetchPopostGrant(oldUrl)
  assert.equal(oldBytes.equals(old.bytes), true, '旧成片下载字节应保持不变')
  await capturePopostScreenshot(page, '05-old-intact.png')
}

export async function runMixRenderRerenderFlow(page: Page, runtime: PopostRuntime): Promise<void> {
  const old = await runFirstRender(page, runtime)
  await rerenderWithNewNarration(page, runtime, old)
  await assertOldRenderIntact(page, old)
}
