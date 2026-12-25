import { expect } from '@playwright/test'
import { LINE, setSegmentReviewScenario, uploadClipThroughUi } from './jm-013-segment-review-web-flow.mts'
import { assertComposedClip, sha256Of } from '../../../api/test/support/jm-014-composition-media.mts'
import { assertNoSecretLeak } from './jm-004-transcription-web-viewer.mts'
import {
  clickCompose,
  fetchGrantBytes,
  jm014PanelScreenshot,
  jm014Screenshot,
  openCompositionTask,
  previewCompositionThroughUi,
  readArchives,
  readFinalState,
  readProjectAssets,
  readTaskSpent,
  reviewSegmentThroughUi,
  uploadClipViaApi,
  writeJm014Artifact,
} from './jm-014-composition-web-flow.mts'
import {
  assertAssetAndArchive,
  assertPreviewAndBrowserDownload,
  cardOf,
  type Composition,
  type FlowContext,
} from './jm-014-composition-web-asserts.mts'

export async function reviewBothSegments({ page, taskId, services }: FlowContext): Promise<void> {
  setSegmentReviewScenario(services, LINE)
  await reviewSegmentThroughUi(page, taskId, 0)
  await reviewSegmentThroughUi(page, taskId, 1)
  await expect(page.getByTestId('final-segment-0')).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('final-segment-1')).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('final-composition-blocker-0')).toHaveCount(0)
  await expect(page.getByTestId('final-license-confirm')).toBeEnabled()
  await expect(page.getByTestId('final-compose-button')).toBeDisabled()
}

export async function composeFirstComposition({ page, taskId }: FlowContext): Promise<Composition> {
  await page.getByTestId('final-license-confirm').check()
  await expect(page.getByTestId('final-compose-button')).toBeEnabled()
  const response = await clickCompose(page, taskId)
  expect(response.status()).toBe(201)
  const body = (await response.json()) as { composition: Composition }
  const v1 = body.composition
  expect(v1.versionNumber).toBe(1)
  expect(Math.abs(v1.output.durationSeconds - 8)).toBeLessThanOrEqual(0.15)
  expect(v1.output.frameCount).toBe(192)
  const notice = page.getByTestId('final-composition-notice')
  await expect(notice).toHaveAttribute('data-tone', 'ok')
  await expect(notice).toContainText('成片 v1')
  await expect(notice).toContainText('8.0 秒')
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute(
    'data-current-composition-id',
    v1.compositionId,
  )
  await expect(page.getByTestId('final-composition-card')).toHaveCount(1)
  const card = cardOf(page, v1.compositionId)
  await expect(card).toHaveAttribute('data-status', 'current')
  await expect(card).toHaveAttribute('data-version-number', '1')
  await expect(card.getByTestId('final-composition-status')).toHaveText('当前成片')
  await expect(card.getByTestId('final-composition-reason')).toHaveCount(0)
  const output = card.getByTestId('final-composition-output')
  for (const fragment of ['8.0 秒', '192 帧', '720×1280', '24fps']) {
    await expect(output).toContainText(fragment)
  }
  await expect(card.getByTestId('final-source-segment-0')).toContainText('第1段 来源 v1')
  await expect(card.getByTestId('final-source-segment-0')).toContainText('首段红4秒.mp4')
  await expect(card.getByTestId('final-source-segment-1')).toContainText('第2段 来源 v1')
  await expect(card.getByTestId('final-source-segment-1')).toContainText('第二段蓝4秒.mp4')
  await expect(card.getByTestId('final-asset-info')).toContainText('即梦成片-')
  await expect(card.getByTestId('final-asset-info')).toContainText('-v1')
  await expect(card.getByTestId('final-asset-info')).toContainText('video / output')
  await expect(card.getByTestId('final-archive-info')).toContainText('complete')
  await expect(card.getByTestId('final-license-info')).toContainText('官方无水印已确认')
  await expect(card.getByTestId('final-license-info')).toContainText('delogo 擦除未启用')
  await expect(page.getByTestId('final-license-confirm')).not.toBeChecked()
  await expect(page.getByTestId('final-compose-button')).toBeDisabled()
  return v1
}

export async function replaceSecondSegmentAndCheckHistory({
  page,
  taskId,
  services,
  clips,
}: FlowContext): Promise<void> {
  setSegmentReviewScenario(services, LINE)
  await uploadClipThroughUi(
    page,
    1,
    { name: '第二段绿6秒.mp4', mimeType: 'video/mp4', buffer: clips.green6 },
    201,
  )
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute('data-current-composition-id', '')
  const card = page.getByTestId('final-composition-card')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-status', 'historical')
  await expect(card.getByTestId('final-composition-status')).toHaveText('历史版本')
  await expect(card.getByTestId('final-composition-reason')).toHaveText('片段已更换')
  await expect(card.getByTestId('final-stale-segment-1')).toContainText('第2段：成片使用 v1（当前 v2）')
  await expect(card.getByTestId('final-composition-output')).toContainText('8.0 秒')
  await expect(page.getByTestId('final-segment-1')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('final-segment-1')).toContainText('当前 v2')
  await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'false')
  await expect(page.getByTestId('final-composition-blocker-0')).toContainText('尚未完成语音复核')
  await expect(page.getByTestId('final-license-confirm')).toBeDisabled()
  await expect(page.getByTestId('final-compose-button')).toBeDisabled()
  const state = await readFinalState(services, taskId)
  expect(state.ready).toBe(false)
  expect(state.currentCompositionId).toBeNull()
  expect(state.compositions).toHaveLength(1)
  const historical = state.compositions[0]!
  expect(historical.status).toBe('historical')
  expect(historical.historicalReason).toBe('segment_changed')
  expect(historical.historicalReasonLabel).toBe('片段已更换')
  expect(historical.staleSegments).toEqual([
    {
      index: 1,
      composedVersionId: historical.sourceSegments[1]!.versionId,
      composedVersionNumber: 1,
      activeVersionId: state.segments[1]!.activeVersionId,
      activeVersionNumber: 2,
    },
  ])
  expect(state.segments[1]!.versionNumber).toBe(2)
}

export async function reviewAndCheckConflict(
  { page, taskId, services, clips }: FlowContext,
  v1: Composition,
): Promise<void> {
  await reviewSegmentThroughUi(page, taskId, 1)
  await expect(page.getByTestId('final-segment-1')).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'true')
  const card = page.getByTestId('final-composition-card')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-status', 'historical')
  await expect(card.getByTestId('final-stale-segment-1')).toContainText('第2段：成片使用 v1（当前 v2）')
  await uploadClipViaApi(services, taskId, 1, clips.green6, '第二段绿6秒冲突替换.mp4')
  await page.getByTestId('final-license-confirm').check()
  await expect(page.getByTestId('final-compose-button')).toBeEnabled()
  const response = await clickCompose(page, taskId)
  expect(response.status()).toBe(409)
  const body = (await response.json()) as { code?: string; message?: string }
  expect(body.code).toBe('JM_TASK_CONFLICT')
  expect(body.message).toBe('任务已变化，请刷新后重试')
  const notice = page.getByTestId('final-composition-notice')
  await expect(notice).toHaveAttribute('data-tone', 'error')
  await expect(notice).toContainText('成片合成失败：任务已变化，请刷新后重试')
  await expect(page.getByTestId('final-composition-error-hint')).toContainText(
    '合成前任务或片段已变化，请刷新后重试。',
  )
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-status', 'historical')
  await expect(card.getByTestId('final-composition-output')).toContainText('8.0 秒')
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute('data-current-composition-id', '')
  const afterConflict = await readFinalState(services, taskId)
  expect(afterConflict.currentCompositionId).toBeNull()
  expect(afterConflict.compositions).toHaveLength(1)
  expect(afterConflict.compositions[0]!.compositionId).toBe(v1.compositionId)
  expect(afterConflict.compositions[0]!.output.sha256).toBe(v1.output.sha256)
  expect(afterConflict.compositions[0]!.status).toBe('historical')
  expect(afterConflict.segments[1]!.versionNumber).toBe(3)
  expect(afterConflict.compositions[0]!.staleSegments[0]!.activeVersionNumber).toBe(3)
  expect((await readProjectAssets(services)).filter((a) => a.name.includes('即梦成片-'))).toHaveLength(1)
  expect((await readArchives(services)).length).toBe(1)
  await jm014Screenshot(page, '03-conflict-keeps-old.png')
  await openCompositionTask(page, services, taskId)
  await expect(card).toHaveAttribute('data-status', 'historical')
  await expect(card.getByTestId('final-stale-segment-1')).toContainText('第2段：成片使用 v1（当前 v3）')
  await expect(page.getByTestId('final-segment-1')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'false')
  await expect(page.getByTestId('final-license-confirm')).toBeDisabled()
  await reviewSegmentThroughUi(page, taskId, 1)
  await expect(page.getByTestId('final-segment-1')).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('final-license-confirm')).toBeEnabled()
  await expect(page.getByTestId('final-license-confirm')).not.toBeChecked()
}

export async function composeSecondComposition(
  { page, services, taskId }: FlowContext,
  v1: Composition,
): Promise<Composition> {
  await page.getByTestId('final-license-confirm').check()
  const response = await clickCompose(page, taskId)
  expect(response.status()).toBe(201)
  const body = (await response.json()) as { composition: Composition }
  const v2 = body.composition
  expect(v2.versionNumber).toBe(2)
  expect(Math.abs(v2.output.durationSeconds - 10)).toBeLessThanOrEqual(0.15)
  expect(v2.output.frameCount).toBe(240)
  await expect(page.getByTestId('final-composition-notice')).toContainText('成片 v2')
  await expect(page.getByTestId('final-composition-notice')).toContainText('10.0 秒')
  await expect(page.getByTestId('final-composition-card')).toHaveCount(2)
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute(
    'data-current-composition-id',
    v2.compositionId,
  )
  const current = cardOf(page, v2.compositionId)
  await expect(current).toHaveAttribute('data-status', 'current')
  await expect(current.getByTestId('final-composition-status')).toHaveText('当前成片')
  await expect(current.getByTestId('final-composition-output')).toContainText('10.0 秒')
  await expect(current.getByTestId('final-composition-output')).toContainText('240 帧')
  await expect(current.getByTestId('final-source-segment-0')).toContainText('第1段 来源 v1')
  await expect(current.getByTestId('final-source-segment-0')).toContainText('首段红4秒.mp4')
  await expect(current.getByTestId('final-source-segment-1')).toContainText('第2段 来源 v3')
  await expect(current.getByTestId('final-source-segment-1')).toContainText('第二段绿6秒冲突替换.mp4')
  const old = cardOf(page, v1.compositionId)
  await expect(old).toHaveAttribute('data-status', 'historical')
  await expect(old.getByTestId('final-composition-status')).toHaveText('历史版本')
  await expect(old.getByTestId('final-composition-reason')).toHaveText('片段已更换')
  await expect(old.getByTestId('final-stale-segment-1')).toContainText('第2段：成片使用 v1（当前 v3）')
  await expect(old.getByTestId('final-composition-output')).toContainText('8.0 秒')
  const state = await readFinalState(services, taskId)
  expect(state.ready).toBe(true)
  expect(state.currentCompositionId).toBe(v2.compositionId)
  expect(state.segments.map((segment) => segment.versionNumber)).toEqual([1, 3])
  expect(state.compositions.map((entry) => entry.versionNumber)).toEqual([2, 1])
  expect(state.compositions[0]!.status).toBe('current')
  expect(state.compositions[1]!.status).toBe('historical')
  expect(state.compositions[0]!.sourceSegments.map((segment) => segment.versionNumber)).toEqual([1, 3])
  expect(state.compositions[0]!.output.sha256).toBe(v2.output.sha256)
  return v2
}

type SummaryDraft = {
  taskId: string
  first: Composition
  second: Composition
  browserDownloadSha256: string
  archiveDownloadSha256: string
}

export async function verifySecondOutputs(ctx: FlowContext, v1: Composition, v2: Composition): Promise<void> {
  const archiveBytes = await assertAssetAndArchive(ctx, v2)
  const assets = await readProjectAssets(ctx.services)
  const composedAssets = assets.filter((entry) => entry.name.includes('即梦成片-'))
  expect(composedAssets.map((entry) => entry.id).sort()).toEqual([v1.asset.assetId, v2.asset.assetId].sort())
  const archives = (await readArchives(ctx.services)).map((entry) => entry.id)
  expect(archives).toHaveLength(2)
  expect(archives).toEqual(expect.arrayContaining([v1.archive.archiveId, v2.archive.archiveId]))
  const bytes = await assertPreviewAndBrowserDownload(ctx, v2, {
    durationSeconds: 10,
    colors: [
      { atSeconds: 2, color: 'red' },
      { atSeconds: 8, color: 'green' },
    ],
  })
  expect(bytes.equals(archiveBytes)).toBe(true)
  await writeJm014Artifact('final-composition-v2-10s.mp4', bytes)
  await jm014Screenshot(ctx.page, '04-second-10s-composition.png')
  await jm014PanelScreenshot(ctx.page, '04-panel-second-10s-composition.png')
  const oldGrant = await previewCompositionThroughUi(ctx.page, ctx.taskId, v1.compositionId)
  const oldBytes = await fetchGrantBytes(oldGrant.url)
  expect(sha256Of(oldBytes)).toBe(v1.output.sha256)
  assertComposedClip(oldBytes, {
    durationSeconds: 8,
    colors: [
      { atSeconds: 2, color: 'red' },
      { atSeconds: 6, color: 'blue' },
    ],
  })
  const paid = ctx.services.simulator.requests.filter(
    (request) => request.path.includes('/v1/speech/syntheses') || request.path.includes('/generate'),
  )
  expect(paid).toEqual([])
  expect(await readTaskSpent(ctx.services, ctx.taskId)).toBe(0)
  await ctx.traffic.flush()
  await assertNoSecretLeak(ctx.page, ctx.traffic, ctx.services)
  expect(ctx.blocked).toEqual([])
  const summary: SummaryDraft = {
    taskId: ctx.taskId,
    first: v1,
    second: v2,
    browserDownloadSha256: sha256Of(bytes),
    archiveDownloadSha256: sha256Of(archiveBytes),
  }
  await writeJm014Artifact('verification-summary.json', `${JSON.stringify(summary, null, 2)}\n`)
}
