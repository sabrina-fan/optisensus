import { expect, type Page } from '@playwright/test'
import { syntheticMp4, syntheticPng } from '../../../api/test/support/jm-006-http-fixtures.mts'
import { expectNotice } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { getReferenceStateApi, recordAt } from './jm-008-reference-web-flow.mts'
import {
  EXTRACT_CROP_A,
  EXTRACT_CROP_CHANGED,
  EXTRACT_CROP_LOW,
  clickAndConfirm,
  clickTaskItem,
  fillCrop,
  textOf,
} from './jm-008-reference-web-common.mts'

type WardrobeFlowInput = { services: NarrationWebServices; taskId: string }
type FirstSegmentSource = { versionA: string; frameA: Buffer; shaA: string }
type ExtractionIds = { extractionIdA: string; cacheKeyA: string; executionsAfterFirst: number }
type ChangedExtraction = { extractionIdChanged: string; cacheKeyChanged: string }
type ReplacementSource = { versionB: string; shaB: string }

async function latestProbedVersionId(services: NarrationWebServices): Promise<string> {
  const probes = services.mediaSimulator!.requests.filter((r) => r.path.includes('/media/probe'))
  const body = probes.at(-1)?.body as { assetVersionId?: string } | undefined
  expect(body?.assetVersionId).toBeTruthy()
  return body!.assetVersionId!
}

async function bindFirstSegment(page: Page, input: WardrobeFlowInput): Promise<FirstSegmentSource> {
  await clickTaskItem(page, input.taskId)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v7')
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('narration-first-segment-input')).toBeAttached()

  // First segment A -> wardrobe source bound; extraction pending.
  input.services.mediaSimulator!.setProbeOverride({
    width: 720,
    height: 1280,
    durationPts: 5000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
  const completeA = page.waitForResponse(
    (res) => res.url().includes('/first-segment/complete') && res.request().method() === 'POST',
    { timeout: 60_000 },
  )
  await page.getByTestId('narration-first-segment-input').setInputFiles({
    name: 'first-teal.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticMp4('jm008-first-teal'),
  })
  expect((await completeA).status()).toBe(200)
  await expectNotice(page, 'ok', '首段视频')
  await expect(page.getByTestId('narration-notice')).toContainText('v8')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v8')
  const versionA = await latestProbedVersionId(input.services)
  const frameA = syntheticPng(720, 1280, [240, 240, 240])
  input.services.mediaSimulator!.setFrameFixture(versionA, {
    bytes: frameA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  await expect(page.getByTestId('jm-wardrobe-source')).toContainText('第一段原片.mp4')
  await expect(page.getByTestId('jm-wardrobe-source')).toContainText('720×1280')
  await expect(page.getByTestId('jm-wardrobe-status')).toHaveText('待提取首段上衣')
  await expect(page.getByTestId('jm-wardrobe-extract')).toBeEnabled()
  const stateAtV8 = await getReferenceStateApi(input.services, input.taskId)
  expect(stateAtV8.task_version).toBe(8)
  const wardrobeAtV8 = recordAt(stateAtV8, 'first_segment_wardrobe')
  const sourceA = recordAt(wardrobeAtV8, 'source')
  expect(textOf(sourceA, 'platform_version_id')).toBe(versionA)
  const shaA = textOf(sourceA, 'sha256')
  expect(wardrobeAtV8.ready).toBe(false)
  expect(wardrobeAtV8.stale).toBe(false)
  expect(wardrobeAtV8.extraction).toBeNull()
  return { versionA, frameA, shaA }
}

async function assertFirstExtractionUi(
  page: Page,
  source: { versionA: string; shaA: string },
): Promise<{ extractionIdA: string; cacheKeyA: string }> {
  const statusV9 = page.getByTestId('jm-wardrobe-status')
  await expect(statusV9).toHaveText('已就绪')
  await expect(statusV9).toHaveAttribute('data-ready', 'true')
  await expect(statusV9).toHaveAttribute('data-stale', 'false')
  await expect(statusV9).toHaveAttribute('data-reason', '')
  const lastV9 = page.getByTestId('jm-wardrobe-last-result')
  await expect(lastV9).toHaveAttribute('data-cache-hit', 'false')
  await expect(lastV9).toHaveAttribute('data-used', '1')
  await expect(lastV9).toHaveAttribute('data-stale', '')
  await expect(lastV9).toHaveAttribute('data-unchanged', '0,2')
  await expect(lastV9).toHaveAttribute('data-frozen', '')
  await expect(lastV9).toContainText('已提取首段上衣参考；已复用分段：第 2 段')
  await expect(lastV9).toContainText('需重算分段：无')
  await expect(lastV9).toContainText('未受影响分段：第 1 段，第 3 段')
  const extractionV9 = page.getByTestId('jm-wardrobe-extraction')
  const extractionIdA = await extractionV9.getAttribute('data-version-id')
  const cacheKeyA = await extractionV9.getAttribute('data-cache-key')
  expect(extractionIdA).toBeTruthy()
  expect(cacheKeyA).toMatch(/^wardrobe-v1-[0-9a-f]{64}$/u)
  await expect(extractionV9).toContainText('400×400')
  await expect(extractionV9).toContainText('裁切 160,320,400×400')
  await expect(extractionV9).toContainText('画幅 720×1280 → 输出 400×400')
  await expect(extractionV9).toContainText(`来源版本 ${source.versionA}`)
  await expect(extractionV9).toContainText(`来源摘要 ${source.shaA.slice(0, 12)}`)
  const usage2V9 = page.getByTestId('jm-wardrobe-usage-2')
  const usage3V9 = page.getByTestId('jm-wardrobe-usage-3')
  await expect(usage2V9).toHaveAttribute('data-same-outfit', 'true')
  await expect(usage2V9).toHaveAttribute('data-uses-wardrobe', 'true')
  await expect(usage2V9).toHaveAttribute('data-stale', 'false')
  await expect(usage2V9).toHaveText('第 2 段 · 同服装 · 复用首段上衣参考 · 基础服装')
  await expect(usage3V9).toHaveAttribute('data-same-outfit', 'false')
  await expect(usage3V9).toHaveAttribute('data-uses-wardrobe', 'false')
  await expect(usage3V9).toHaveAttribute('data-stale', 'false')
  await expect(usage3V9).toHaveText('第 3 段 · 不同服装 · 不复用首段上衣参考 · 自定义：红色连衣裙')
  return { extractionIdA: extractionIdA!, cacheKeyA: cacheKeyA! }
}

async function verifyWardrobePreview(page: Page): Promise<void> {
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-wardrobe-preview'),
    method: 'POST',
    suffix: '/wardrobe/read-grants',
    status: 200,
  })
  const wardrobeImage = page.getByTestId('jm-wardrobe-preview-image')
  await expect(wardrobeImage).toBeVisible()
  await expect
    .poll(async () =>
      wardrobeImage.evaluate((element) => {
        const image = element as HTMLImageElement
        return [image.complete, image.naturalWidth, image.naturalHeight]
      }),
    )
    .toEqual([true, 400, 400])
}

async function runFirstExtraction(
  page: Page,
  input: WardrobeFlowInput,
  source: FirstSegmentSource,
): Promise<ExtractionIds> {
  await fillCrop(page, 'jm-wardrobe', EXTRACT_CROP_A)
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-wardrobe-extract'),
    method: 'POST',
    suffix: '/wardrobe/extract',
    status: 200,
  })
  await expectNotice(page, 'ok', '已提取首段上衣参考（v9）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v9')
  const ids = await assertFirstExtractionUi(page, source)
  const executionsAfterFirst = input.services.mediaSimulator!.executions.size
  const refsV9 = await getReferenceStateApi(input.services, input.taskId)
  expect(refsV9.task_version).toBe(9)
  const wardrobeV9 = recordAt(refsV9, 'first_segment_wardrobe')
  expect(wardrobeV9.ready).toBe(true)
  expect(wardrobeV9.stale).toBe(false)
  const extractionA = recordAt(wardrobeV9, 'extraction')
  expect(textOf(extractionA, 'cache_key')).toBe(ids.cacheKeyA)
  await verifyWardrobePreview(page)
  await page.getByTestId('jm-wardrobe-section').scrollIntoViewIfNeeded()
  await input.services.screenshot(page, '04-wardrobe-extracted-v9.png')
  return { ...ids, executionsAfterFirst }
}

async function verifyWardrobeCacheHit(
  page: Page,
  input: { services: NarrationWebServices },
  ids: ExtractionIds,
): Promise<void> {
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-wardrobe-extract'),
    method: 'POST',
    suffix: '/wardrobe/extract',
    status: 200,
  })
  await expectNotice(page, 'ok', '已命中首段上衣参考缓存（v9）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v9')
  const lastV9 = page.getByTestId('jm-wardrobe-last-result')
  await expect(lastV9).toHaveAttribute('data-cache-hit', 'true')
  await expect(lastV9).toContainText('已命中首段上衣参考缓存；已复用分段：第 2 段')
  const extractionV9 = page.getByTestId('jm-wardrobe-extraction')
  await expect(extractionV9).toHaveAttribute('data-version-id', ids.extractionIdA)
  await expect(extractionV9).toHaveAttribute('data-cache-key', ids.cacheKeyA)
  expect(input.services.mediaSimulator!.executions.size).toBe(ids.executionsAfterFirst)
}

async function verifyWardrobeChangedCrop(
  page: Page,
  input: { services: NarrationWebServices },
  ids: ExtractionIds,
): Promise<ChangedExtraction> {
  await fillCrop(page, 'jm-wardrobe', EXTRACT_CROP_CHANGED)
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-wardrobe-extract'),
    method: 'POST',
    suffix: '/wardrobe/extract',
    status: 200,
  })
  await expectNotice(page, 'ok', '已提取首段上衣参考（v10）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v10')
  const lastV9 = page.getByTestId('jm-wardrobe-last-result')
  await expect(lastV9).toHaveAttribute('data-cache-hit', 'false')
  await expect(lastV9).toHaveAttribute('data-used', '1')
  await expect(lastV9).toHaveAttribute('data-stale', '1')
  await expect(lastV9).toHaveAttribute('data-unchanged', '0,2')
  await expect(lastV9).toContainText('需重算分段：第 2 段')
  const statusV9 = page.getByTestId('jm-wardrobe-status')
  await expect(statusV9).toHaveText('需重算受影响分段')
  await expect(statusV9).toHaveAttribute('data-stale', 'true')
  await expect(page.getByTestId('jm-wardrobe-stale')).toHaveText('需重算受影响分段：第 2 段')
  const extractionV9 = page.getByTestId('jm-wardrobe-extraction')
  const extractionIdChanged = await extractionV9.getAttribute('data-version-id')
  const cacheKeyChanged = await extractionV9.getAttribute('data-cache-key')
  expect(extractionIdChanged).not.toBe(ids.extractionIdA)
  expect(cacheKeyChanged).not.toBe(ids.cacheKeyA)
  await expect(extractionV9).toContainText('裁切 200,300,320×320')
  const usage2V9 = page.getByTestId('jm-wardrobe-usage-2')
  const usage3V9 = page.getByTestId('jm-wardrobe-usage-3')
  await expect(usage2V9).toHaveAttribute('data-stale', 'true')
  await expect(usage2V9).toHaveText('第 2 段 · 同服装 · 复用首段上衣参考 · 基础服装 · 需重算')
  await expect(usage3V9).toHaveAttribute('data-stale', 'false')
  // The previously previewed asset is stale; hide its preview until refreshed.
  await expect(page.getByTestId('jm-wardrobe-preview-image')).toHaveCount(0)
  expect(input.services.mediaSimulator!.executions.size).toBe(ids.executionsAfterFirst + 1)
  await input.services.screenshot(page, '05-wardrobe-changed-crop-v10.png')
  return { extractionIdChanged: extractionIdChanged!, cacheKeyChanged: cacheKeyChanged! }
}

async function verifyWardrobeLowQuality(
  page: Page,
  input: {
    services: NarrationWebServices
    taskId: string
    source: FirstSegmentSource
    changed: ChangedExtraction
  },
): Promise<void> {
  input.services.mediaSimulator!.setFrameFixture(input.source.versionA, {
    bytes: input.source.frameA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
    fail: { code: 'LOW_QUALITY' },
  })
  await fillCrop(page, 'jm-wardrobe', EXTRACT_CROP_LOW)
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-wardrobe-extract'),
    method: 'POST',
    suffix: '/wardrobe/extract',
    status: 422,
  })
  await expectNotice(page, 'error', '首段没有检测到足够清楚的单人上衣画面')
  await expect(page.getByTestId('narration-notice')).toContainText('重新选取')
  await expect(page.getByTestId('jm-wardrobe-error')).toContainText('重新选取')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v10')
  const extractionV9 = page.getByTestId('jm-wardrobe-extraction')
  await expect(extractionV9).toHaveAttribute('data-version-id', input.changed.extractionIdChanged)
  await expect(extractionV9).toHaveAttribute('data-cache-key', input.changed.cacheKeyChanged)
  const statusV9 = page.getByTestId('jm-wardrobe-status')
  await expect(statusV9).toHaveText('需重算受影响分段')
  const refsAfterLow = await getReferenceStateApi(input.services, input.taskId)
  expect(refsAfterLow.task_version).toBe(10)
  expect(textOf(recordAt(recordAt(refsAfterLow, 'first_segment_wardrobe'), 'extraction'), 'id')).toBeTruthy()
  await input.services.screenshot(page, '06-wardrobe-low-quality-v10.png')
}

async function replaceFirstSegment(
  page: Page,
  input: { services: NarrationWebServices; taskId: string; source: FirstSegmentSource },
): Promise<ReplacementSource> {
  input.services.mediaSimulator!.setProbeOverride({
    width: 720,
    height: 1280,
    durationPts: 5000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
  const completeB = page.waitForResponse(
    (res) => res.url().includes('/first-segment/complete') && res.request().method() === 'POST',
    { timeout: 60_000 },
  )
  await page.getByTestId('narration-first-segment-input').setInputFiles({
    name: 'first-navy.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticMp4('jm008-first-navy'),
  })
  expect((await completeB).status()).toBe(200)
  await expectNotice(page, 'ok', '首段视频')
  await expect(page.getByTestId('narration-notice')).toContainText('v11')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v11')
  const versionB = await latestProbedVersionId(input.services)
  expect(versionB).not.toBe(input.source.versionA)
  const frameB = syntheticPng(720, 1280, [200, 220, 240])
  input.services.mediaSimulator!.setFrameFixture(versionB, {
    bytes: frameB,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  await expect(page.getByTestId('jm-wardrobe-source')).toContainText('第一段原片.mp4')
  await expect(page.getByTestId('jm-wardrobe-source')).not.toContainText(input.source.shaA.slice(0, 12))
  const status = page.getByTestId('jm-wardrobe-status')
  await expect(status).toHaveText('首段视频已更换，待重新提取')
  await expect(status).toHaveAttribute('data-ready', 'false')
  await expect(status).toHaveAttribute('data-stale', 'true')
  await expect(status).toHaveAttribute('data-reason', 'first_segment_changed')
  await expect(page.getByTestId('jm-wardrobe-stale')).toHaveText('首段视频已更换，待重新提取')
  await expect(page.getByTestId('jm-wardrobe-extraction')).toHaveCount(0)
  await expect(page.getByTestId('jm-wardrobe-preview')).toBeDisabled()
  const stateAtV11 = await getReferenceStateApi(input.services, input.taskId)
  expect(stateAtV11.task_version).toBe(11)
  const wardrobeV11 = recordAt(stateAtV11, 'first_segment_wardrobe')
  expect(wardrobeV11.ready).toBe(false)
  expect(wardrobeV11.stale).toBe(true)
  expect(textOf(wardrobeV11, 'stale_reason')).toBe('first_segment_changed')
  expect(wardrobeV11.extraction).toBeNull()
  const shaB = textOf(recordAt(wardrobeV11, 'source'), 'sha256')
  expect(shaB).not.toBe(input.source.shaA)
  await input.services.screenshot(page, '07-wardrobe-source-changed-v11.png')
  return { versionB, shaB }
}

async function reextractFromNewSource(
  page: Page,
  input: {
    services: NarrationWebServices
    taskId: string
    replacement: ReplacementSource
    changed: ChangedExtraction
    executionsAfterFirst: number
  },
): Promise<void> {
  await fillCrop(page, 'jm-wardrobe', EXTRACT_CROP_CHANGED)
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-wardrobe-extract'),
    method: 'POST',
    suffix: '/wardrobe/extract',
    status: 200,
  })
  await expectNotice(page, 'ok', '已提取首段上衣参考（v12）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v12')
  const lastV9 = page.getByTestId('jm-wardrobe-last-result')
  await expect(lastV9).toHaveAttribute('data-cache-hit', 'false')
  await expect(lastV9).toHaveAttribute('data-used', '1')
  await expect(lastV9).toHaveAttribute('data-stale', '1')
  await expect(lastV9).toHaveAttribute('data-unchanged', '0,2')
  const extractionV12 = page.getByTestId('jm-wardrobe-extraction')
  await expect(extractionV12).toBeVisible()
  const extractionIdB = await extractionV12.getAttribute('data-version-id')
  const cacheKeyB = await extractionV12.getAttribute('data-cache-key')
  expect(extractionIdB).toBeTruthy()
  expect(extractionIdB).not.toBe(input.changed.extractionIdChanged)
  expect(cacheKeyB).not.toBe(input.changed.cacheKeyChanged)
  await expect(extractionV12).toContainText(`来源版本 ${input.replacement.versionB}`)
  await expect(extractionV12).toContainText(`来源摘要 ${input.replacement.shaB.slice(0, 12)}`)
  const statusV9 = page.getByTestId('jm-wardrobe-status')
  await expect(statusV9).toHaveText('需重算受影响分段')
  await expect(page.getByTestId('jm-wardrobe-stale')).toHaveText('需重算受影响分段：第 2 段')
  const usage2V9 = page.getByTestId('jm-wardrobe-usage-2')
  const usage3V9 = page.getByTestId('jm-wardrobe-usage-3')
  await expect(usage2V9).toHaveAttribute('data-stale', 'true')
  await expect(usage2V9).toContainText('需重算')
  await expect(usage3V9).toHaveAttribute('data-stale', 'false')
  expect(input.services.mediaSimulator!.executions.size).toBe(input.executionsAfterFirst + 3)
  const refsV12 = await getReferenceStateApi(input.services, input.taskId)
  expect(refsV12.task_version).toBe(12)
  const wardrobeV12 = recordAt(refsV12, 'first_segment_wardrobe')
  expect(wardrobeV12.ready).toBe(true)
  expect(wardrobeV12.stale).toBe(true)
  expect(textOf(recordAt(wardrobeV12, 'extraction'), 'source_sha256')).toBe(input.replacement.shaB)
  await input.services.screenshot(page, '08-wardrobe-reextracted-v12.png')
}

export async function verifyWardrobeFlow(page: Page, input: WardrobeFlowInput): Promise<void> {
  const source = await bindFirstSegment(page, input)
  const extraction = await runFirstExtraction(page, input, source)
  await verifyWardrobeCacheHit(page, input, extraction)
  const changed = await verifyWardrobeChangedCrop(page, input, extraction)
  await verifyWardrobeLowQuality(page, { services: input.services, taskId: input.taskId, source, changed })
  const replacement = await replaceFirstSegment(page, {
    services: input.services,
    taskId: input.taskId,
    source,
  })
  await reextractFromNewSource(page, {
    services: input.services,
    taskId: input.taskId,
    replacement,
    changed,
    executionsAfterFirst: extraction.executionsAfterFirst,
  })
}
