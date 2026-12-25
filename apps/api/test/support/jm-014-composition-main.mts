import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { getTask, taskOf } from './jm-http-flow.mts'
import {
  assertJmError,
  ctxRequest,
  resetReviewScenarios,
  setupSegmentBase,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import {
  assertCompositionAsset,
  assertCompositionArchive,
  assertCompositionHolds,
  assertCompositionOutput,
  assertPolicy,
  assertStoredOutputFile,
} from './jm-014-composition-asserts.mts'
import {
  composeFinal,
  composeFinalOk,
  paidModelCalls,
  platformUploadCreates,
  projectArchiveIds,
  projectAssets,
  readFinalBytes,
  readFinalState,
  reviewPassed,
  segmentPathOf,
  taskVersionOf,
  uploadClip,
  uploadReviewedClip,
  type CompositionView,
  type FinalCompositionsState,
} from './jm-014-composition-fixtures.mts'
import { syntheticClip } from './jm-014-composition-media.mts'
import { assertInitialState, assertLicenseAndReviewGates } from './jm-014-composition-gates.mts'

type Composed = { composition: CompositionView; state: FinalCompositionsState }

const FIRST_COLORS = [
  { atSeconds: 0.5, color: 'red' as const },
  { atSeconds: 3.5, color: 'red' as const },
  { atSeconds: 4.5, color: 'blue' as const },
  { atSeconds: 7.5, color: 'blue' as const },
]

const SECOND_COLORS = [
  { atSeconds: 0.5, color: 'red' as const },
  { atSeconds: 3.5, color: 'red' as const },
  { atSeconds: 4.5, color: 'green' as const },
  { atSeconds: 7.5, color: 'green' as const },
  { atSeconds: 9.5, color: 'green' as const },
]

async function composeFirst(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  versions: { seg0: string; seg1: string },
): Promise<{ first: Composed; firstBytes: Buffer; seg0: string; seg1: string }> {
  const uploadsBefore = platformUploadCreates(platform)
  const version = await taskVersionOf(base)
  const first = await composeFinalOk(base, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assert.equal(platformUploadCreates(platform), uploadsBefore + 1)
  assertPolicy(first.state)
  assert.equal(first.state.currentCompositionId, first.composition.compositionId)
  assert.equal(first.state.compositions.length, 1)
  assert.equal(first.composition.isCurrent, true)
  assert.equal(first.composition.status, 'current')
  assert.equal(first.composition.statusLabel, '当前成片')
  assert.equal(first.composition.historicalReason, null)
  assert.equal(first.composition.historicalReasonLabel, null)
  assert.deepEqual(first.composition.staleSegments, [])
  assertCompositionOutput(first.composition, {
    taskId: base.task.id,
    versionNumber: 1,
    durationSeconds: 8,
    frameCount: 192,
    durations: [4, 4],
    versionNumbers: [1, 1],
  })
  assert.deepEqual(
    first.composition.sourceSegments.map((source) => [source.index, source.versionId]),
    [
      [0, versions.seg0],
      [1, versions.seg1],
    ],
  )
  const preview = await readFinalBytes(base, first.composition.compositionId, 'preview')
  assert.equal(preview.grant.purpose, 'preview')
  assert.equal(preview.grant.versionId, first.composition.output.versionId)
  const firstBytes = await assertStoredOutputFile(base, first.composition, {
    durationSeconds: 8,
    colors: FIRST_COLORS,
  })
  assert.ok(preview.bytes.equals(firstBytes), '预览授权下载内容应与成片一致')
  await assertCompositionAsset(base, first.composition)
  await assertCompositionArchive(base, first.composition, firstBytes)
  assertCompositionHolds(platform, first.composition)
  return { first, firstBytes, seg0: versions.seg0, seg1: versions.seg1 }
}

function assertHistoricalSnapshot(
  during: FinalCompositionsState,
  composed: { first: Composed; seg1: string },
  seg1V2: string,
): void {
  assert.equal(during.currentCompositionId, null)
  assert.equal(during.compositions.length, 1)
  const old = during.compositions[0]!
  assert.equal(old.compositionId, composed.first.composition.compositionId)
  assert.equal(old.status, 'historical')
  assert.equal(old.statusLabel, '历史版本')
  assert.equal(old.isCurrent, false)
  assert.equal(old.historicalReason, 'segment_changed')
  assert.equal(old.historicalReasonLabel, '片段已更换')
  assert.deepEqual(old.staleSegments, [
    {
      index: 1,
      composedVersionId: composed.seg1,
      composedVersionNumber: 1,
      activeVersionId: seg1V2,
      activeVersionNumber: 2,
    },
  ])
}

async function assertDuringReview(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  composed: { first: Composed; firstBytes: Buffer; seg1: string },
): Promise<{ seg1V2: string; oldBytes: Buffer }> {
  const green6 = syntheticClip({ color: 'green', seconds: 6 })
  const replaced = await uploadClip(base, 1, green6, '第二段6秒.mp4')
  const seg1V2 = replaced.segments[1]?.activeVersionId
  assert.ok(seg1V2)
  assert.equal(replaced.segments[1]?.versionNumber, 2)
  assert.equal(replaced.segments[1]?.state, 'unreviewed')
  assert.equal(replaced.ready, false)
  const during = await readFinalState(base)
  assertHistoricalSnapshot(during, composed, seg1V2)
  assert.equal(during.ready, false)
  assert.equal(during.segments[1]?.activeVersionId, seg1V2)
  assert.equal(during.segments[1]?.versionNumber, 2)
  assert.equal(during.segments[1]?.state, 'unreviewed')
  assert.ok(
    during.blockers.some(
      (blocker) => blocker.code === 'review_required' && blocker.message.includes('第2段'),
    ),
  )
  const version = await taskVersionOf(base)
  const uploadsBefore = platformUploadCreates(platform)
  assertJmError(
    await composeFinal(base, { expectedVersion: version, licenseAuthorized: true, watermarkErase: false }),
    base.group,
    409,
    'JM_SEGMENT_REVIEW_REQUIRED',
  )
  assert.equal(platformUploadCreates(platform), uploadsBefore)
  const afterGate = await readFinalState(base)
  assert.equal(afterGate.compositions.length, 1)
  assert.equal(afterGate.currentCompositionId, null)
  assert.equal((await projectAssets(base)).length, 1)
  assert.equal((await projectArchiveIds(base)).length, 1)
  const oldBytes = await assertStoredOutputFile(base, composed.first.composition, {
    durationSeconds: 8,
    colors: FIRST_COLORS,
  })
  assert.ok(oldBytes.equals(composed.firstBytes))
  return { seg1V2, oldBytes }
}

async function requestSecond(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  input: {
    first: Composed
    seg0: string
    seg1V2: string
  },
): Promise<Composed> {
  const uploadsBefore = platformUploadCreates(platform)
  const version = await taskVersionOf(base)
  const second = await composeFinalOk(base, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assert.equal(platformUploadCreates(platform), uploadsBefore + 1)
  assert.equal(second.composition.versionNumber, 2)
  assert.equal(second.composition.isCurrent, true)
  assert.equal(second.composition.status, 'current')
  assert.equal(second.composition.statusLabel, '当前成片')
  assert.equal(second.composition.historicalReason, null)
  assert.deepEqual(second.composition.staleSegments, [])
  assertCompositionOutput(second.composition, {
    taskId: base.task.id,
    versionNumber: 2,
    durationSeconds: 10,
    frameCount: 240,
    durations: [4, 6],
    versionNumbers: [1, 2],
  })
  assert.deepEqual(
    second.composition.sourceSegments.map((source) => [source.index, source.versionId]),
    [
      [0, input.seg0],
      [1, input.seg1V2],
    ],
  )
  assert.notEqual(second.composition.output.sha256, input.first.composition.output.sha256)
  assert.notEqual(second.composition.asset.assetId, input.first.composition.asset.assetId)
  assert.notEqual(second.composition.archive.archiveId, input.first.composition.archive.archiveId)
  return second
}

async function assertSecondFinalState(
  base: SegmentBase,
  input: {
    first: Composed
    second: Composed
    seg1V1: string
    seg1V2: string
  },
): Promise<void> {
  const finalState = await readFinalState(base)
  assert.equal(finalState.currentCompositionId, input.second.composition.compositionId)
  assert.equal(finalState.ready, true)
  assert.deepEqual(
    finalState.compositions.map((entry) => [
      entry.compositionId,
      entry.isCurrent,
      entry.status,
      entry.historicalReason,
    ]),
    [
      [input.second.composition.compositionId, true, 'current', null],
      [input.first.composition.compositionId, false, 'historical', 'segment_changed'],
    ],
  )
  assert.deepEqual(finalState.compositions[1]?.staleSegments, [
    {
      index: 1,
      composedVersionId: input.seg1V1,
      composedVersionNumber: 1,
      activeVersionId: input.seg1V2,
      activeVersionNumber: 2,
    },
  ])
  assert.equal(finalState.segments[1]?.activeVersionId, input.seg1V2)
}

async function composeSecond(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  input: {
    first: Composed
    firstBytes: Buffer
    seg0: string
    seg1V1: string
    seg1V2: string
  },
): Promise<{ second: Composed; secondBytes: Buffer }> {
  const second = await requestSecond(base, platform, input)
  await assertSecondFinalState(base, { ...input, second })
  const secondBytes = await assertStoredOutputFile(base, second.composition, {
    durationSeconds: 10,
    colors: SECOND_COLORS,
  })
  await assertCompositionAsset(base, input.first.composition)
  await assertCompositionAsset(base, second.composition)
  assert.equal((await projectAssets(base)).length, 2, '项目资产应保留旧成片并新增新成片')
  await assertCompositionArchive(base, input.first.composition, input.firstBytes)
  await assertCompositionArchive(base, second.composition, secondBytes)
  assertCompositionHolds(platform, input.first.composition)
  assertCompositionHolds(platform, second.composition)
  const oldPreview = await readFinalBytes(base, input.first.composition.compositionId, 'preview')
  assert.ok(oldPreview.bytes.equals(input.firstBytes), '历史成片仍可预览下载且内容不变')
  const secondPreview = await readFinalBytes(base, second.composition.compositionId, 'preview')
  assert.ok(secondPreview.bytes.equals(secondBytes))
  assert.equal(paidModelCalls(base), 0)
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.spent, 0)
  return { second, secondBytes }
}

async function assertRestoredHistory(
  base: SegmentBase,
  input: {
    first: Composed
    second: Composed
    firstBytes: Buffer
    secondBytes: Buffer
    seg1V1: string
    seg1V2: string
  },
): Promise<void> {
  const restoredResponse = await ctxRequest(base, 'POST', segmentPathOf(base, 1, 'restore'), {
    versionId: input.seg1V1,
  })
  assert.equal(restoredResponse.status, 200, `恢复片段版本响应异常: ${restoredResponse.text}`)
  const restored = await readFinalState(base)
  assert.equal(restored.ready, true)
  assert.equal(restored.currentCompositionId, input.first.composition.compositionId)
  assert.equal(restored.segments[1]?.activeVersionId, input.seg1V1)
  assert.deepEqual(
    restored.compositions.map((entry) => [entry.compositionId, entry.isCurrent, entry.historicalReason]),
    [
      [input.second.composition.compositionId, false, 'segment_changed'],
      [input.first.composition.compositionId, true, null],
    ],
  )
  assert.deepEqual(restored.compositions[0]?.staleSegments, [
    {
      index: 1,
      composedVersionId: input.seg1V2,
      composedVersionNumber: 2,
      activeVersionId: input.seg1V1,
      activeVersionNumber: 1,
    },
  ])
  assert.deepEqual(restored.compositions[1]?.staleSegments, [])
  const secondPreview = await readFinalBytes(base, input.second.composition.compositionId, 'preview')
  assert.ok(secondPreview.bytes.equals(input.secondBytes), '历史 10 秒成片保留并可下载')
  const firstPreview = await readFinalBytes(base, input.first.composition.compositionId, 'preview')
  assert.ok(firstPreview.bytes.equals(input.firstBytes), '恢复后旧 8 秒成片重新成为当前成片')
}

export async function runMainCompositionScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-final-main', {
    segments: [{ text: '今天天气很好，我们一起去公园散步' }, { text: '今天天气很好，我们一起去公园散步' }],
  })
  await assertInitialState(base)
  await assertLicenseAndReviewGates(base, platform)
  const red4 = syntheticClip({ color: 'red', seconds: 4 })
  const blue4 = syntheticClip({ color: 'blue', seconds: 4 })
  const reviewed0 = await uploadReviewedClip(base, 0, red4, '第一段4秒红.mp4')
  const seg0 = reviewed0.segments[0]?.activeVersionId
  assert.ok(seg0)
  const reviewed1 = await uploadReviewedClip(base, 1, blue4, '第二段4秒蓝.mp4')
  const seg1V1 = reviewed1.segments[1]?.activeVersionId
  assert.ok(seg1V1)
  assert.equal(reviewed1.ready, true)
  assert.equal(reviewed1.taskStatus, 'complete')
  const { first, firstBytes } = await composeFirst(base, platform, { seg0, seg1: seg1V1 })
  const { seg1V2, oldBytes } = await assertDuringReview(base, platform, { first, firstBytes, seg1: seg1V1 })
  const reviewedReplacement = await reviewPassed(base, 1)
  assert.equal(reviewedReplacement.ready, true)
  const afterReview = await readFinalState(base)
  assert.equal(afterReview.ready, true)
  assert.equal(afterReview.compositions.length, 1)
  assert.equal(afterReview.compositions[0]?.historicalReason, 'segment_changed')
  const { second, secondBytes } = await composeSecond(base, platform, {
    first,
    firstBytes,
    seg0,
    seg1V1,
    seg1V2,
  })
  assert.ok(oldBytes.length > 0)
  await assertRestoredHistory(base, {
    first,
    second,
    firstBytes,
    secondBytes,
    seg1V1,
    seg1V2,
  })
  assert.equal(paidModelCalls(base), 0)
}
