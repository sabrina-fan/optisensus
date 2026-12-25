import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { requestsOf } from './jm-010-generation-api-checks.mts'
import {
  currentTask,
  GENERATION_MODEL_ID,
  GENERATION_PROFILE,
  generationOf,
  generationResponseOf,
  getGeneration,
  overridePrompt,
  readBudget,
  seedGeneratedArtifact,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import { assertJmError, fetchGrant } from './jm-http-flow.mts'
import {
  issueSegmentGrant,
  readSegmentState,
  type SegmentBase,
  type SegmentState,
} from './jm-013-segment-review-fixtures.mts'
import { readFinalState } from './jm-014-composition-fixtures.mts'
import {
  previewOf,
  previewRemake,
  remakeGeneration,
  type RemakePreviewView,
} from './jm-011-recovery-fixtures.mts'
import {
  assertPreviewNoSideEffects,
  manualComposedBase,
  segmentOf,
  sha256Hex,
} from './jm-011-remake-support.mts'

function assertPreviewCostAtStart(preview: RemakePreviewView): void {
  assert.equal(preview.cost.unit, 'provider_fee_micros')
  assert.equal(preview.cost.additionalEstimatedAmount, 400)
  assert.equal(preview.cost.pricingStatus, 'configured')
  assert.equal(preview.cost.ratePerSecond, 100)
  assert.equal(preview.cost.taskBudget, 5000)
  assert.equal(preview.cost.committedAmount, 0)
  assert.equal(preview.cost.remainingBefore, 5000)
  assert.equal(preview.cost.remainingAfter, 4600)
  assert.equal(preview.cost.accountAvailableBefore, 5_000_000)
  assert.equal(preview.cost.accountAvailableAfter, 4_999_600)
  assert.equal(preview.cost.shortfall, 0)
  assert.equal(preview.cost.accountShortfall, 0)
}

function assertPreviewIdentityAndPlan(preview: RemakePreviewView, beforeState: SegmentState): void {
  const seg1 = segmentOf(beforeState, 0)
  const seg2 = segmentOf(beforeState, 1)
  const seg1Version = seg1.versions[0]!
  const seg2Version = seg2.versions[0]!
  assert.equal(preview.eligible, true)
  assert.deepEqual(preview.blockers, [])
  assert.deepEqual(preview.plan, {
    resolution: '720p',
    aspectRatio: '9:16',
    durationSec: 4,
    mode: 'standard',
    prompt: preview.plan!.prompt,
  })
  assert.ok(preview.plan!.prompt.length > 0)
  assert.deepEqual(preview.model, {
    profileKey: GENERATION_PROFILE,
    configVersion: 1,
    modelId: GENERATION_MODEL_ID,
  })
  assert.equal(preview.nextVersionNumber, 2)
  assert.equal(preview.relation, 'replace_active_keep_history')
  assert.deepEqual(preview.currentVersion, {
    versionId: seg1.activeVersionId,
    versionNumber: 1,
    sha256: seg1Version.sha256,
    fileName: seg1Version.fileName,
    contentType: seg1Version.contentType,
    byteSize: seg1Version.byteSize,
  })
  assert.deepEqual(preview.otherSegments, [
    {
      segmentIndex: 2,
      activeVersionId: seg2.activeVersionId,
      versionNumber: 1,
      sha256: seg2Version.sha256,
      fileName: seg2Version.fileName,
      byteSize: seg2Version.byteSize,
      unchanged: true,
    },
  ])
}

function assertInitialCompositionRelation(preview: RemakePreviewView, compositionId: string): void {
  assert.deepEqual(preview.composition, {
    latestCompositionId: compositionId,
    latestVersionNumber: 1,
    latestStatus: 'current',
    latestHistoricalReason: null,
    latestStaleSegments: [],
    afterStatus: 'historical',
    afterHistoricalReason: 'segment_changed',
    afterStaleSegments: [
      {
        segmentIndex: 1,
        composedVersionNumber: 1,
        activeVersionNumber: 2,
      },
    ],
    becomesHistorical: true,
  })
  assert.match(preview.previewSignature, /^[a-f0-9]{64}$/u)
}

function assertInitialPreviewRelation(
  preview: RemakePreviewView,
  beforeState: SegmentState,
  compositionId: string,
): void {
  assertPreviewIdentityAndPlan(preview, beforeState)
  assertPreviewCostAtStart(preview)
  assertInitialCompositionRelation(preview, compositionId)
}

async function assertFailedRemakeKeepsCurrent(
  base: GenerationBase,
  segmentBase: SegmentBase,
  beforeState: SegmentState,
  compositionId: string,
): Promise<void> {
  const generation = generationOf(await getGeneration(base))
  assert.equal(generation.attempts.length, 1)
  const failed = generation.attempts[0]!
  assert.equal(failed.mode, 'replace')
  assert.equal(failed.status, 'failed')
  assert.equal(failed.errorCode, 'MODEL_PROVIDER_REJECTED')
  assert.equal(failed.versionId, null)
  assert.equal(failed.artifact, null)
  assert.equal(generation.activeAttemptId, null)
  const state = await readSegmentState(segmentBase)
  assert.deepEqual(segmentOf(state, 0).versions, segmentOf(beforeState, 0).versions)
  assert.deepEqual(segmentOf(state, 1).versions, segmentOf(beforeState, 1).versions)
  assert.equal(segmentOf(state, 0).activeVersionId, segmentOf(beforeState, 0).activeVersionId)
  const final = await readFinalState(segmentBase)
  assert.equal(final.currentCompositionId, compositionId)
  assert.equal(final.compositions.length, 1)
  assert.equal(final.compositions[0]!.status, 'current')
  assert.deepEqual(final.compositions[0]!.staleSegments, [])
  const budget = await readBudget(base)
  const seg1Requests = requestsOf(budget, 1)
  assert.equal(seg1Requests.length, 1)
  assert.equal(seg1Requests[0]!.status, 'released')
  assert.equal(seg1Requests[0]!.reserved_amount, 0)
  assert.equal(seg1Requests[0]!.settled_amount, 0)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 1)
}

async function submitSuccessfulRemake(
  base: GenerationBase,
  preview: RemakePreviewView,
  beforeState: SegmentState,
): Promise<{ attempt: GenerationAttemptView; body: Record<string, unknown> }> {
  const body = {
    segmentIndex: 1,
    expectedVersion: preview.taskVersion,
    idempotencyKey: 'jm011-remake-success',
    previewSignature: preview.previewSignature,
  }
  const first = generationResponseOf(await remakeGeneration(base, body))
  assert.equal(first.replayed, false)
  const attempt = first.attempt!
  assert.equal(attempt.mode, 'replace')
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.segmentIndex, 1)
  assert.equal(attempt.resolution, '720p')
  assert.equal(attempt.versionNumber, 2)
  assert.ok(attempt.versionId)
  assert.notEqual(attempt.versionId, segmentOf(beforeState, 0).activeVersionId)
  assert.ok(attempt.artifact)
  assert.equal(attempt.artifact.width, 720)
  assert.equal(attempt.artifact.height, 1280)
  assert.equal((attempt as unknown as { reservedAmount?: number }).reservedAmount, 400)
  assert.ok(attempt.prompt.includes('重做提示词变更'))
  return { attempt, body }
}

async function assertReplayAndConflict(
  base: GenerationBase,
  body: Record<string, unknown>,
  attempt: GenerationAttemptView,
): Promise<void> {
  const submitsAfterSuccess = submitOperations(base)
  const replayed = generationResponseOf(await remakeGeneration(base, body))
  assert.equal(replayed.replayed, true)
  assert.equal(replayed.attempt!.attemptId, attempt.attemptId)
  assert.equal(submitOperations(base), submitsAfterSuccess)
  const conflict = await remakeGeneration(base, { ...body, segmentIndex: 2 })
  assertJmError(conflict, base.group, 409, 'JM_GENERATION_CONFLICT')
  assert.equal(submitOperations(base), submitsAfterSuccess)
}

async function assertSegmentReplacement(
  beforeState: SegmentState,
  segmentBase: SegmentBase,
  attempt: GenerationAttemptView,
): Promise<void> {
  const after = await readSegmentState(segmentBase)
  const seg1 = segmentOf(after, 0)
  const oldSeg1 = seg1.versions.find(
    (version) => version.versionId === segmentOf(beforeState, 0).activeVersionId,
  )
  const newSeg1 = seg1.versions.find((version) => version.versionId === attempt.versionId)
  assert.ok(oldSeg1 && newSeg1)
  assert.equal(seg1.versions.length, 2)
  assert.equal(seg1.activeVersionId, attempt.versionId)
  assert.equal(seg1.versionNumber, 2)
  assert.equal(oldSeg1.isActive, false)
  assert.equal(oldSeg1.sha256, segmentOf(beforeState, 0).versions[0]!.sha256)
  assert.equal(newSeg1.isActive, true)
  assert.equal(newSeg1.sha256, attempt.artifact!.digest)
  assert.deepEqual(segmentOf(after, 1), segmentOf(beforeState, 1), '其他分段版本与摘要应保留')
}

async function assertHistoricalCompositionAfterSuccess(
  segmentBase: SegmentBase,
  beforeState: SegmentState,
  compositionId: string,
  attempt: GenerationAttemptView,
): Promise<void> {
  const final = await readFinalState(segmentBase)
  assert.equal(final.currentCompositionId, null, '重新合成前旧成片不得标为当前版本')
  assert.equal(final.compositions.length, 1)
  const oldComposition = final.compositions[0]!
  assert.equal(oldComposition.compositionId, compositionId)
  assert.equal(oldComposition.status, 'historical')
  assert.equal(oldComposition.historicalReason, 'segment_changed')
  assert.deepEqual(oldComposition.staleSegments, [
    {
      index: 0,
      composedVersionId: segmentOf(beforeState, 0).activeVersionId!,
      composedVersionNumber: 1,
      activeVersionId: attempt.versionId,
      activeVersionNumber: 2,
    },
  ])
  assert.equal(oldComposition.sourceSegments[1]!.versionId, segmentOf(beforeState, 1).activeVersionId)
}

async function assertSuccessBudgetAndDownload(
  base: GenerationBase,
  segmentBase: SegmentBase,
  attempt: GenerationAttemptView,
): Promise<{ versionId: string; digest: string }> {
  const budget = await readBudget(base)
  const seg1Requests = requestsOf(budget, 1)
  assert.equal(seg1Requests.length, 2)
  assert.equal(seg1Requests[0]!.status, 'released')
  assert.equal(seg1Requests[1]!.status, 'settled')
  assert.equal(seg1Requests[1]!.settled_amount, 80)
  assert.equal(requestsOf(budget, 2).length, 0, '其他分段不新增消耗')
  assert.equal(budget.actual_spent_total, 80)
  assert.equal(budget.account?.settled_amount, 80)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 2)
  seedGeneratedArtifact(base, attempt)
  const grant = await issueSegmentGrant(segmentBase, 0, { purpose: 'transfer' })
  assert.equal(grant.versionId, attempt.artifact!.platformVersionId)
  const downloaded = await fetchGrant(grant)
  assert.equal(downloaded.status, 200)
  assert.equal(downloaded.headers.get('content-type'), 'video/mp4')
  assert.equal(sha256Hex(downloaded.bytes), attempt.artifact!.digest)
  return { versionId: attempt.versionId!, digest: attempt.artifact!.digest }
}

async function assertSuccessfulRemake(
  base: GenerationBase,
  segmentBase: SegmentBase,
  beforeState: SegmentState,
  compositionId: string,
  preview: RemakePreviewView,
): Promise<{ versionId: string; digest: string }> {
  const { attempt, body } = await submitSuccessfulRemake(base, preview, beforeState)
  await assertReplayAndConflict(base, body, attempt)
  await assertSegmentReplacement(beforeState, segmentBase, attempt)
  await assertHistoricalCompositionAfterSuccess(segmentBase, beforeState, compositionId, attempt)
  return assertSuccessBudgetAndDownload(base, segmentBase, attempt)
}

async function assertFailedRemakeAfterHistorical(
  base: GenerationBase,
  segmentBase: SegmentBase,
  previous: { versionId: string; digest: string },
  beforeSeg2: NonNullable<ReturnType<typeof segmentOf>>,
): Promise<void> {
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, true)
  assert.equal(preview.currentVersion?.versionId, previous.versionId)
  assert.equal(preview.nextVersionNumber, 3)
  assert.ok(preview.composition)
  assert.equal(preview.composition.latestStatus, 'historical')
  assert.equal(preview.composition.afterStatus, 'historical')
  assert.equal(preview.composition.becomesHistorical, false)
  assert.equal(preview.composition.latestHistoricalReason, 'segment_changed')
  assert.deepEqual(preview.composition.latestStaleSegments, [
    { segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 },
  ])
  assert.deepEqual(preview.composition.afterStaleSegments, [
    { segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 3 },
  ])
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  const failed = await remakeGeneration(base, {
    segmentIndex: 1,
    expectedVersion: preview.taskVersion,
    idempotencyKey: 'jm011-remake-fail-historical',
    previewSignature: preview.previewSignature,
  })
  assertJmError(failed, base.group, 502, 'MODEL_PROVIDER_REJECTED')
  const state = await readSegmentState(segmentBase)
  const seg1 = segmentOf(state, 0)
  assert.equal(seg1.activeVersionId, previous.versionId)
  assert.equal(seg1.versionNumber, 2)
  assert.equal(seg1.versions.length, 2)
  assert.equal(seg1.versions.find((version) => version.isActive)!.sha256, previous.digest)
  assert.deepEqual(segmentOf(state, 1), beforeSeg2)
  const final = await readFinalState(segmentBase)
  assert.equal(final.currentCompositionId, null, '失败后不得把历史成片标为当前版本')
  assert.equal(final.compositions.length, 1)
  assert.equal(final.compositions[0]!.status, 'historical')
  assert.equal(final.compositions[0]!.historicalReason, 'segment_changed')
  const budget = await readBudget(base)
  const requests = requestsOf(budget, 1)
  assert.equal(requests.length, 3)
  assert.equal(requests[2]!.status, 'released')
  assert.equal(budget.actual_spent_total, 80)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 3)
}

async function assertStalePreviewRejected(base: GenerationBase, preview: RemakePreviewView): Promise<void> {
  await overridePrompt(base, 1, '重做提示词变更')
  const changedVersion = (await currentTask(base)).version
  assertJmError(
    await remakeGeneration(base, {
      segmentIndex: 1,
      expectedVersion: changedVersion,
      idempotencyKey: 'jm011-remake-stale',
      previewSignature: preview.previewSignature,
    }),
    base.group,
    409,
    'JM_REMAKE_PREVIEW_STALE',
  )
  assert.equal(generationOf(await getGeneration(base)).attempts.length, 0)
  assert.equal((await readBudget(base)).requests.length, 0)
  assert.equal(submitOperations(base), 0)
}

export async function assertRemakeMainFlow(
  env: ApiHttpTestEnvironment,
  red4: Buffer,
  blue4: Buffer,
): Promise<void> {
  const { base, segmentBase, composition, beforeState } = await manualComposedBase(
    env,
    'remake-main',
    red4,
    blue4,
  )
  const taskBefore = await currentTask(base)
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.taskId, base.task.id)
  assert.equal(preview.taskVersion, taskBefore.version)
  assert.equal(preview.segmentIndex, 1)
  assertInitialPreviewRelation(preview, beforeState, composition.compositionId)
  await assertPreviewNoSideEffects(base, taskBefore.version)
  await assertStalePreviewRejected(base, preview)
  const preview2 = previewOf(await previewRemake(base, 1))
  assert.notEqual(preview2.previewSignature, preview.previewSignature)
  assert.equal(preview2.eligible, true)
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  const failed = await remakeGeneration(base, {
    segmentIndex: 1,
    expectedVersion: preview2.taskVersion,
    idempotencyKey: 'jm011-remake-fail-current',
    previewSignature: preview2.previewSignature,
  })
  assertJmError(failed, base.group, 502, 'MODEL_PROVIDER_REJECTED')
  await assertFailedRemakeKeepsCurrent(base, segmentBase, beforeState, composition.compositionId)
  const preview3 = previewOf(await previewRemake(base, 1))
  assert.equal(preview3.eligible, true)
  assert.deepEqual(preview3.composition?.latestStaleSegments, [])
  assert.equal(preview3.composition?.afterStatus, 'historical')
  const previous = await assertSuccessfulRemake(
    base,
    segmentBase,
    beforeState,
    composition.compositionId,
    preview3,
  )
  const afterState = await readSegmentState(segmentBase)
  await assertFailedRemakeAfterHistorical(base, segmentBase, previous, segmentOf(afterState, 1))
}
