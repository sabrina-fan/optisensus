import { expect, type Page } from '@playwright/test'
import { assertComposedClip, sha256Of } from '../../../api/test/support/jm-014-composition-media.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import type { recordNarrationTraffic } from './jm-001-narration-web-flow.mts'
import {
  downloadCompositionThroughUi,
  fetchGrantBytes,
  previewCompositionThroughUi,
  readArchiveDetail,
  readArchiveDownloadBytes,
  readArchives,
  readFinalState,
  readProjectAssets,
} from './jm-014-composition-web-flow.mts'

export type Composition = Awaited<ReturnType<typeof readFinalState>>['compositions'][number]

export type CompositionClips = { red4: Buffer; blue4: Buffer; green6: Buffer }

export type FlowContext = {
  page: Page
  taskId: string
  services: NarrationWebServices
  traffic: ReturnType<typeof recordNarrationTraffic>
  blocked: string[]
  clips: CompositionClips
}

export function cardOf(page: Page, compositionId: string) {
  return page.locator(`[data-testid="final-composition-card"][data-composition-id="${compositionId}"]`)
}

export async function assertPolicyTexts(page: Page): Promise<void> {
  await expect(page.getByTestId('final-policy-billing')).toContainText('不提交即梦')
  await expect(page.getByTestId('final-policy-billing')).toContainText('不消耗积分')
  await expect(page.getByTestId('final-policy-license')).toContainText('官方无水印')
  await expect(page.getByTestId('final-policy-license')).toContainText('delogo')
  await expect(page.getByTestId('final-policy-license')).toContainText('默认不启用')
  const limits = page.getByTestId('final-policy-limitations')
  for (const fragment of ['按段落顺序', '720×1280', '24fps', 'AAC', '44.1kHz', '未通过复核', '历史版本']) {
    await expect(limits).toContainText(fragment)
  }
}

export async function assertInitialPanel({ page }: FlowContext): Promise<void> {
  const panel = page.getByTestId('final-composition-panel')
  await expect(panel).toHaveAttribute('data-can-write', 'true')
  await expect(panel).toHaveAttribute('data-current-composition-id', '')
  await expect(page.getByTestId('final-composition-readonly')).toHaveCount(0)
  await assertPolicyTexts(page)
  await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'false')
  await expect(page.getByTestId('final-composition-blocker-0')).toContainText('尚未完成语音复核')
  await expect(page.getByTestId('final-segment-0')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('final-segment-0')).toContainText('当前 v1')
  await expect(page.getByTestId('final-composition-empty')).toContainText('还没有成片')
  await expect(page.getByTestId('final-license-confirm')).toBeDisabled()
  await expect(page.getByTestId('final-license-confirm')).not.toBeChecked()
  await expect(page.getByTestId('final-compose-button')).toBeDisabled()
}

export async function assertApiMatchesComposition(
  { services, taskId, page }: FlowContext,
  composition: Composition,
  activeVersions: [number, number],
): Promise<void> {
  const state = await readFinalState(services, taskId)
  expect(state.ready).toBe(true)
  expect(state.currentCompositionId).toBe(composition.compositionId)
  expect(state.segments.map((segment) => segment.versionNumber)).toEqual(activeVersions)
  expect(state.compositions).toHaveLength(1)
  const stored = state.compositions[0]!
  expect(stored.compositionId).toBe(composition.compositionId)
  expect(stored.status).toBe('current')
  expect(stored.output.sha256).toBe(composition.output.sha256)
  expect(stored.output.durationSeconds).toBeCloseTo(composition.output.durationSeconds, 1)
  expect(stored.sourceSegments.map((segment) => segment.versionNumber)).toEqual(activeVersions)
  expect(stored.asset.assetId).toBe(composition.asset.assetId)
  expect(stored.archive.archiveId).toBe(composition.archive.archiveId)
  expect(stored.license.officialWatermarkFree).toBe(true)
  expect(stored.license.watermarkErase).toBe(false)
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute(
    'data-current-composition-id',
    composition.compositionId,
  )
}

export async function assertAssetAndArchive(
  { services }: FlowContext,
  composition: Composition,
): Promise<Buffer> {
  const assets = await readProjectAssets(services)
  const asset = assets.find((entry) => entry.id === composition.asset.assetId)
  expect(asset, '成片应写入项目资产').toBeTruthy()
  expect(asset!.name).toBe(composition.asset.name)
  expect(asset!.category).toBe('video')
  expect(asset!.purpose).toBe('output')
  expect(asset!.currentVersion?.versionId).toBe(composition.output.versionId)
  expect(asset!.currentVersion?.sha256).toBe(composition.output.sha256)
  const archiveIds = (await readArchives(services)).map((entry) => entry.id)
  expect(archiveIds).toContain(composition.archive.archiveId)
  const archive = await readArchiveDetail(services, composition.archive.archiveId)
  expect(archive.status).toBe('complete')
  expect(archive.archiveKey).toBe(`jm-final-${composition.compositionId}`)
  expect(archive.manifestSha256).toBe(composition.archive.manifestSha256)
  expect(archive.manifestSha256).toMatch(/^[0-9a-f]{64}$/u)
  const item = archive.items.find((entry) => entry.itemKey === 'final')
  expect(item, '归档应包含 final 项').toBeTruthy()
  expect(item!.kind).toBe('final')
  expect(item!.fileName).toBe(composition.output.fileName)
  expect(item!.byteSize).toBe(composition.output.byteSize)
  expect(item!.sha256).toBe(composition.output.sha256)
  expect(item!.versionId).toBe(composition.output.versionId)
  const bytes = await readArchiveDownloadBytes(services, archive.id, item!.id)
  expect(sha256Of(bytes)).toBe(composition.output.sha256)
  return bytes
}

type ClipExpectation = {
  durationSeconds: number
  colors: Array<{ atSeconds: number; color: 'red' | 'blue' | 'green' }>
}

export async function assertPreviewAndBrowserDownload(
  { page, taskId }: FlowContext,
  composition: Composition,
  expected: ClipExpectation,
): Promise<Buffer> {
  const grant = await previewCompositionThroughUi(page, taskId, composition.compositionId)
  expect(grant.purpose).toBe('preview')
  expect(grant.versionId).toBe(composition.output.versionId)
  const player = page.getByTestId('final-preview-player')
  await expect(player).toBeVisible()
  await expect(player).toHaveAttribute('data-composition-id', composition.compositionId)
  await expect(player).toHaveAttribute('data-version-id', composition.output.versionId)
  await expect(player).toHaveAttribute('src', grant.url)
  const previewBytes = await fetchGrantBytes(grant.url)
  expect(sha256Of(previewBytes)).toBe(composition.output.sha256)
  assertComposedClip(previewBytes, expected)
  const download = await downloadCompositionThroughUi(page, composition.compositionId)
  expect(download.suggestedFilename).toBe(composition.output.fileName)
  expect(sha256Of(download.bytes)).toBe(composition.output.sha256)
  expect(sha256Of(download.bytes)).toBe(sha256Of(previewBytes))
  assertComposedClip(download.bytes, expected)
  return download.bytes
}
