import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { finishWebAudit } from './jm-010-generation-web-audit.mts'
import {
  getGenerationViaApi,
  getSegmentReviewsViaApi,
  getTaskViaApi,
  openGenerationTask,
  seedGeneratedArtifact,
  type SegmentReviewSummary,
} from './jm-010-generation-web-flow.mts'
import { loginNarration, recordNarrationTraffic } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import {
  confirmRemakeThroughUi,
  jm011CompositionScreenshot,
  jm011PanelScreenshot,
  jm011Screenshot,
  prepareManualComposedTask,
  previewRemakeThroughUi,
  readBudget,
  submitOperationCount,
  type RemakePreviewLite,
} from './jm-011-remake-web-flow.mts'
import { runRemakeFailurePhase } from './jm-011-remake-web-failure.mts'
import type { JmGenerationAttempt } from '../../lib/jm-generation-types.ts'

type RemakeVersion = SegmentReviewSummary['segments'][number]['versions'][number]

type RemakeWebContext = {
  taskId: string
  compositionId: string
  taskBeforeVersion: number
  seg1VersionBefore: RemakeVersion
  seg2VersionBefore: RemakeVersion
  beforeReviews: SegmentReviewSummary
  submitsBefore: number
}

type ClipPair = { red4: Buffer; blue4: Buffer }

async function prepareRemakeWebContext(
  page: Page,
  services: NarrationWebServices,
  clips: ClipPair,
): Promise<RemakeWebContext> {
  const { taskId, composition } = await prepareManualComposedTask(services, {
    name: 'JM-012 单段重做 Web',
    red4: clips.red4,
    blue4: clips.blue4,
  })
  const taskBefore = await getTaskViaApi(services, taskId)
  assert.ok(typeof taskBefore.version === 'number')
  const beforeReviews = await getSegmentReviewsViaApi(services, taskId)
  const seg1Before = beforeReviews.segments[0]!
  const seg2Before = beforeReviews.segments[1]!
  const seg1VersionBefore = seg1Before.versions.find((version) => version.isActive)
  const seg2VersionBefore = seg2Before.versions.find((version) => version.isActive)
  assert.ok(seg1VersionBefore && seg2VersionBefore)
  assert.equal(seg1VersionBefore.versionNumber, 1)
  assert.equal(seg2VersionBefore.versionNumber, 1)
  assert.equal(seg1VersionBefore.fileName, '首段红4秒.mp4')
  assert.equal(seg2VersionBefore.fileName, '第二段蓝4秒.mp4')
  const submitsBefore = submitOperationCount(services)
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, taskId)
  const finalPanel = page.getByTestId('final-composition-panel')
  const finalCard = page.getByTestId('final-composition-card')
  await expect(finalPanel).toHaveAttribute('data-current-composition-id', composition.compositionId)
  await expect(finalCard).toHaveAttribute('data-status', 'current')
  await jm011Screenshot(page, '01-remake-before-current-composition.png')
  return {
    taskId,
    compositionId: composition.compositionId,
    taskBeforeVersion: taskBefore.version,
    seg1VersionBefore,
    seg2VersionBefore,
    beforeReviews,
    submitsBefore,
  }
}

function assertFirstPreviewResponse(preview1: RemakePreviewLite, ctx: RemakeWebContext): void {
  assert.equal(preview1.taskId, ctx.taskId)
  assert.equal(preview1.segmentIndex, 1)
  assert.equal(preview1.taskVersion, ctx.taskBeforeVersion)
  assert.equal(preview1.eligible, true)
  assert.deepEqual(preview1.blockers, [])
  assert.equal(preview1.nextVersionNumber, 2)
  assert.equal(preview1.currentVersion?.versionId, ctx.seg1VersionBefore.versionId)
  assert.equal(preview1.currentVersion?.versionNumber, 1)
  assert.equal(preview1.currentVersion?.sha256, ctx.seg1VersionBefore.sha256)
  assert.equal(preview1.currentVersion?.fileName, '首段红4秒.mp4')
  assert.equal(preview1.otherSegments.length, 1)
  assert.deepEqual(
    preview1.otherSegments.map((segment) => ({
      segmentIndex: segment.segmentIndex,
      activeVersionId: segment.activeVersionId,
      versionNumber: segment.versionNumber,
      sha256: segment.sha256,
      fileName: segment.fileName,
      unchanged: segment.unchanged,
    })),
    [
      {
        segmentIndex: 2,
        activeVersionId: ctx.seg2VersionBefore.versionId,
        versionNumber: 1,
        sha256: ctx.seg2VersionBefore.sha256,
        fileName: '第二段蓝4秒.mp4',
        unchanged: true,
      },
    ],
  )
  assert.equal(preview1.cost.additionalEstimatedAmount, 500)
  assert.equal(preview1.cost.taskBudget, 5000)
  assert.equal(preview1.cost.committedAmount, 0)
  assert.equal(preview1.cost.remainingBefore, 5000)
  assert.equal(preview1.cost.remainingAfter, 4500)
  assert.equal(preview1.composition?.latestStatus, 'current')
  assert.equal(preview1.composition?.afterStatus, 'historical')
  assert.equal(preview1.composition?.afterHistoricalReason, 'segment_changed')
  assert.equal(preview1.composition?.becomesHistorical, true)
  assert.deepEqual(preview1.composition?.afterStaleSegments, [
    { segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 },
  ])
  assert.match(preview1.previewSignature, /^[a-f0-9]{64}$/u)
}

async function assertFirstPreviewUi(
  page: Page,
  ctx: RemakeWebContext,
  preview1: RemakePreviewLite,
): Promise<void> {
  const previewPanel = page.getByTestId('narration-remake-preview-1')
  await expect(previewPanel).toBeVisible()
  await expect(previewPanel).toHaveAttribute('data-eligible', 'true')
  await expect(previewPanel).toHaveAttribute('data-next-version-number', '2')
  await expect(previewPanel).toHaveAttribute('data-preview-signature', preview1.previewSignature)
  await expect(page.getByTestId('narration-remake-cost-1')).toHaveAttribute('data-additional-amount', '500')
  await expect(page.getByTestId('narration-remake-cost-1')).toContainText('新增预计消耗')
  await expect(page.getByTestId('narration-remake-cost-1')).toHaveText('新增预计消耗：0.000500 元')
  await expect(page.getByTestId('narration-remake-budget-1')).toContainText('任务预算 0.005000 元')
  await expect(page.getByTestId('narration-remake-budget-1')).toContainText('重做后剩余 0.004500 元')
  const relation1 = page.getByTestId('narration-remake-relation-1')
  await expect(relation1).toHaveAttribute('data-current-version-number', '1')
  await expect(relation1).toHaveAttribute('data-current-sha256', ctx.seg1VersionBefore.sha256)
  await expect(relation1).toContainText('首段红4秒.mp4')
  await expect(relation1).toContainText(ctx.seg1VersionBefore.sha256)
  const other1 = page.getByTestId('narration-remake-other-1-2')
  await expect(other1).toHaveAttribute('data-version-number', '1')
  await expect(other1).toHaveAttribute('data-sha256', ctx.seg2VersionBefore.sha256)
  await expect(other1).toContainText('第2段')
  await expect(other1).toContainText('第二段蓝4秒.mp4')
  await expect(other1).toContainText('保持不变')
  const compositionRelation1 = page.getByTestId('narration-remake-composition-1')
  await expect(compositionRelation1).toHaveAttribute('data-latest-status', 'current')
  await expect(compositionRelation1).toHaveAttribute('data-after-status', 'historical')
  await expect(compositionRelation1).toHaveAttribute('data-becomes-historical', 'true')
  await expect(compositionRelation1).toHaveAttribute('data-after-stale', '1:1->2')
  await expect(compositionRelation1).toContainText('历史版本')
  await expect(compositionRelation1).toContainText('重新合成')
  await expect(page.getByTestId('narration-remake-blockers-1')).toHaveCount(0)
  await expect(page.getByTestId('narration-remake-confirm-1')).toBeEnabled()
}

async function assertNoPreviewWrites(services: NarrationWebServices, ctx: RemakeWebContext): Promise<void> {
  assert.equal((await getTaskViaApi(services, ctx.taskId)).version, ctx.taskBeforeVersion)
  assert.deepEqual((await getGenerationViaApi(services, ctx.taskId)).attempts, [])
  const budgetAfterPreview = await readBudget(services, ctx.taskId)
  assert.equal(budgetAfterPreview.requests.length, 0)
  assert.equal(budgetAfterPreview.actual_spent_total, 0)
  assert.equal(submitOperationCount(services), ctx.submitsBefore)
}

async function confirmRemakeAndAssert(
  page: Page,
  services: NarrationWebServices,
  ctx: RemakeWebContext,
): Promise<JmGenerationAttempt> {
  const confirmResponse = await confirmRemakeThroughUi(page, ctx.taskId, 1, 200)
  const confirmBody = (await confirmResponse.json()) as {
    status: string
    replayed: boolean
    attempt: JmGenerationAttempt
  }
  assert.equal(confirmBody.status, 'ok')
  assert.equal(confirmBody.replayed, false)
  const attempt = confirmBody.attempt
  assert.equal(attempt.mode, 'replace')
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.segmentIndex, 1)
  assert.equal(attempt.versionNumber, 2)
  assert.ok(attempt.versionId)
  assert.notEqual(attempt.versionId, ctx.seg1VersionBefore.versionId)
  assert.ok(attempt.artifact)
  assert.equal(attempt.artifact.width, 720)
  assert.equal(attempt.artifact.height, 1280)
  seedGeneratedArtifact(services, attempt)
  return attempt
}

async function assertSuccessUi(page: Page, attempt: JmGenerationAttempt): Promise<void> {
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText('成片版本 v2')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText(attempt.versionId!)
  await expect(page.getByTestId('narration-remake-preview-1')).toHaveCount(0)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('第1段重做完成')
  const finalPanel = page.getByTestId('final-composition-panel')
  const finalCard = page.getByTestId('final-composition-card')
  await expect(finalPanel).toHaveAttribute('data-current-composition-id', '')
  await expect(finalCard).toHaveCount(1)
  await expect(finalCard).toHaveAttribute('data-status', 'historical')
  await expect(finalCard.getByTestId('final-composition-status')).toHaveText('历史版本')
  await expect(finalCard.getByTestId('final-stale-segment-0')).toContainText('第1段：成片使用 v1（当前 v2）')
}

async function assertSuccessReviewsAndBudget(
  services: NarrationWebServices,
  ctx: RemakeWebContext,
  attempt: JmGenerationAttempt,
): Promise<void> {
  const afterSuccessReviews = await getSegmentReviewsViaApi(services, ctx.taskId)
  const seg1AfterSuccess = afterSuccessReviews.segments[0]!
  assert.equal(seg1AfterSuccess.versions.length, 2)
  const oldSeg1 = seg1AfterSuccess.versions.find(
    (version) => version.versionId === ctx.seg1VersionBefore.versionId,
  )
  const newSeg1 = seg1AfterSuccess.versions.find((version) => version.isActive)
  assert.ok(oldSeg1 && newSeg1)
  assert.equal(oldSeg1.isActive, false)
  assert.equal(oldSeg1.sha256, ctx.seg1VersionBefore.sha256)
  assert.equal(newSeg1.versionId, attempt.versionId)
  assert.equal(newSeg1.versionNumber, 2)
  assert.equal(newSeg1.sha256, attempt.artifact!.digest)
  assert.deepEqual(afterSuccessReviews.segments[1], ctx.beforeReviews.segments[1])
  const budgetAfterSuccess = await readBudget(services, ctx.taskId)
  const seg1RequestsAfterSuccess = budgetAfterSuccess.requests.filter(
    (request) => request.segment_index === 1,
  )
  assert.equal(seg1RequestsAfterSuccess.length, 1)
  assert.equal(seg1RequestsAfterSuccess[0]!.status, 'settled')
  assert.equal(seg1RequestsAfterSuccess[0]!.settled_amount, 80)
  assert.equal(budgetAfterSuccess.requests.filter((request) => request.segment_index === 2).length, 0)
  assert.equal(budgetAfterSuccess.actual_spent_total, 80)
  assert.equal(budgetAfterSuccess.reconciliation.balanced, true)
  assert.equal(submitOperationCount(services), ctx.submitsBefore + 1)
}

function assertSecondPreview(
  preview2: RemakePreviewLite,
  ctx: RemakeWebContext,
  attempt: JmGenerationAttempt,
): void {
  assert.equal(preview2.eligible, true)
  assert.equal(preview2.nextVersionNumber, 3)
  assert.equal(preview2.currentVersion?.versionId, attempt.versionId)
  assert.equal(preview2.currentVersion?.sha256, attempt.artifact!.digest)
  assert.equal(preview2.cost.additionalEstimatedAmount, 500)
  assert.equal(preview2.cost.committedAmount, 80)
  assert.equal(preview2.cost.remainingBefore, 4920)
  assert.equal(preview2.cost.remainingAfter, 4420)
  assert.deepEqual(
    preview2.otherSegments.map((segment) => segment.activeVersionId),
    [ctx.seg2VersionBefore.versionId],
  )
  assert.equal(preview2.composition?.latestStatus, 'historical')
  assert.equal(preview2.composition?.latestHistoricalReason, 'segment_changed')
  assert.equal(preview2.composition?.afterStatus, 'historical')
  assert.equal(preview2.composition?.becomesHistorical, false)
  assert.deepEqual(preview2.composition?.latestStaleSegments, [
    { segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 },
  ])
  assert.deepEqual(preview2.composition?.afterStaleSegments, [
    { segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 3 },
  ])
}

async function assertSecondPreviewUi(page: Page, attempt: JmGenerationAttempt): Promise<void> {
  const compositionRelation2 = page.getByTestId('narration-remake-composition-1')
  await expect(compositionRelation2).toHaveAttribute('data-latest-status', 'historical')
  await expect(compositionRelation2).toHaveAttribute('data-after-status', 'historical')
  await expect(compositionRelation2).toHaveAttribute('data-becomes-historical', 'false')
  await expect(compositionRelation2).toHaveAttribute('data-latest-stale', '1:1->2')
  await expect(compositionRelation2).toHaveAttribute('data-after-stale', '1:1->3')
  await expect(compositionRelation2).toContainText('已是历史版本')
  await expect(compositionRelation2).toContainText('不会标为当前版本')
  await expect(page.getByTestId('narration-remake-relation-1')).toHaveAttribute(
    'data-current-version-number',
    '2',
  )
  await expect(page.getByTestId('narration-remake-relation-1')).toHaveAttribute(
    'data-current-sha256',
    attempt.artifact!.digest,
  )
}

export async function runRemakeWebScenario(
  page: Page,
  services: NarrationWebServices,
  clips: ClipPair,
): Promise<void> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const ctx = await prepareRemakeWebContext(page, services, clips)
  const preview1 = await previewRemakeThroughUi(page, ctx.taskId, 1)
  assertFirstPreviewResponse(preview1, ctx)
  await assertFirstPreviewUi(page, ctx, preview1)
  await assertNoPreviewWrites(services, ctx)
  await jm011Screenshot(page, '02-remake-preview-current-composition.png')
  await jm011PanelScreenshot(page, '02-panel-remake-preview.png')
  const attempt = await confirmRemakeAndAssert(page, services, ctx)
  await assertSuccessUi(page, attempt)
  await assertSuccessReviewsAndBudget(services, ctx, attempt)
  await jm011Screenshot(page, '03-remake-success-historical-composition.png')
  await jm011PanelScreenshot(page, '03-panel-remake-success.png')
  await jm011CompositionScreenshot(page, '03-panel-composition-historical.png')
  const preview2 = await previewRemakeThroughUi(page, ctx.taskId, 1)
  assertSecondPreview(preview2, ctx, attempt)
  await assertSecondPreviewUi(page, attempt)
  await jm011Screenshot(page, '04-remake-preview-historical.png')
  await jm011PanelScreenshot(page, '04-panel-remake-preview-historical.png')
  await runRemakeFailurePhase(page, services, ctx, attempt)
  await finishWebAudit(page, traffic, services, blocked)
}
