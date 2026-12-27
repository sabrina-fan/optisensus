import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  LINE,
  assertJmError,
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
  archivedDownloadBytes,
  composeFinal,
  composeFinalOk,
  paidModelCalls,
  platformUploadCreates,
  projectArchiveIds,
  projectAssets,
  readFinalBytes,
  readFinalState,
  reviewPassed,
  taskVersionOf,
  uploadClip,
  uploadReviewedClip,
  type CompositionView,
  type FinalCompositionsState,
} from './jm-014-composition-fixtures.mts'
import { syntheticClip } from './jm-014-composition-media.mts'

const COLORS = [
  { atSeconds: 0.5, color: 'red' as const },
  { atSeconds: 3.5, color: 'red' as const },
  { atSeconds: 4.5, color: 'blue' as const },
  { atSeconds: 7.5, color: 'blue' as const },
]

type Composed = { composition: CompositionView; state: FinalCompositionsState }
type Restart = () => Promise<PermissionContext>

function assertLowComposition(first: Composed): void {
  assertPolicy(first.state, { width: 480, height: 854 })
  assert.equal(first.state.currentCompositionId, first.composition.compositionId)
  assertCompositionOutput(first.composition, {
    taskId: first.state.taskId,
    versionNumber: 1,
    durationSeconds: 8,
    frameCount: 192,
    durations: [4, 4],
    versionNumbers: [1, 1],
    width: 480,
    height: 854,
    sourceSizes: [
      { width: 480, height: 854 },
      { width: 720, height: 1280 },
    ],
  })
}

function assertHighRecomposition(second: Composed): void {
  assertPolicy(second.state, { width: 720, height: 1280 })
  assert.equal(second.state.currentCompositionId, second.composition.compositionId)
  assertCompositionOutput(second.composition, {
    taskId: second.state.taskId,
    versionNumber: 2,
    durationSeconds: 8,
    frameCount: 192,
    durations: [4, 4],
    versionNumbers: [2, 1],
    width: 720,
    height: 1280,
    sourceSizes: [
      { width: 720, height: 1280 },
      { width: 720, height: 1280 },
    ],
  })
}

async function assertPublished(base: SegmentBase, composition: CompositionView): Promise<Buffer> {
  const width = composition.output.width
  const height = composition.output.height
  const bytes = await assertStoredOutputFile(base, composition, {
    durationSeconds: composition.output.durationSeconds,
    width,
    height,
    colors: COLORS,
  })
  const preview = await readFinalBytes(base, composition.compositionId, 'preview')
  assert.equal(preview.grant.purpose, 'preview')
  assert.equal(preview.grant.versionId, composition.output.versionId)
  assert.ok(preview.bytes.equals(bytes), '预览授权下载内容应与新档成片一致')
  await assertCompositionAsset(base, composition)
  await assertCompositionArchive(base, composition, bytes)
  assertCompositionHolds(base.platform, composition)
  return bytes
}

function assertHistoricalAfterFirstReplacement(
  state: FinalCompositionsState,
  first: CompositionView,
  firstVersionId: string,
  replacementVersionId: string,
): void {
  assert.equal(state.ready, false)
  assert.equal(state.currentCompositionId, null)
  assert.equal(state.compositions.length, 1)
  const historical = state.compositions[0]!
  assert.equal(historical.compositionId, first.compositionId)
  assert.equal(historical.status, 'historical')
  assert.equal(historical.historicalReason, 'segment_changed')
  assert.equal(historical.output.width, 480)
  assert.equal(historical.output.height, 854)
  assert.deepEqual(historical.staleSegments, [
    {
      index: 0,
      composedVersionId: firstVersionId,
      composedVersionNumber: 1,
      activeVersionId: replacementVersionId,
      activeVersionNumber: 2,
    },
  ])
}

type Published = { composition: CompositionView; bytes: Buffer }

async function assertRestartReadback(
  base: SegmentBase,
  { composition: first, bytes: firstBytes }: Published,
  { composition: second, bytes: secondBytes }: Published,
  restart: Restart | undefined,
): Promise<void> {
  if (restart) base.ctx = await restart()
  const state = await readFinalState(base)
  assertPolicy(state, { width: 720, height: 1280 })
  assert.equal(state.currentCompositionId, second.compositionId)
  assert.deepEqual(
    state.compositions.map((entry) => [
      entry.compositionId,
      entry.status,
      entry.output.width,
      entry.output.height,
    ]),
    [
      [second.compositionId, 'current', 720, 1280],
      [first.compositionId, 'historical', 480, 854],
    ],
  )
  const oldPreview = await readFinalBytes(base, first.compositionId, 'preview')
  assert.ok(oldPreview.bytes.equals(firstBytes), '重启后历史低清成片仍可预览且字节不变')
  const oldArchive = await archivedDownloadBytes(base, first.archive.archiveId, first.archive.itemId)
  assert.ok(oldArchive.equals(firstBytes), '重启后历史低清归档下载字节不变')
  const newPreview = await readFinalBytes(base, second.compositionId, 'preview')
  assert.ok(newPreview.bytes.equals(secondBytes), '重启后当前高清成片仍可预览且字节不变')
  assert.equal((await projectAssets(base)).length, 2)
  assert.equal((await projectArchiveIds(base)).length, 2)
}

async function publishLowDefinition(base: SegmentBase, platform: AssetsPlatformStub) {
  const uploadsBefore = platformUploadCreates(platform)
  assertJmError(
    await composeFinal(base, {
      expectedVersion: await taskVersionOf(base),
      licenseAuthorized: false,
    }),
    base.group,
    403,
    'JM_WATERMARK_LICENSE_REQUIRED',
  )
  assert.equal(platformUploadCreates(platform), uploadsBefore)

  const reviewed0 = await uploadReviewedClip(
    base,
    0,
    syntheticClip({ color: 'red', seconds: 4, width: 480, height: 854 }),
    '低清首段4秒红.mp4',
  )
  const firstVersionId = reviewed0.segments[0]?.activeVersionId
  assert.ok(firstVersionId)
  await uploadReviewedClip(
    base,
    1,
    syntheticClip({ color: 'blue', seconds: 4, width: 720, height: 1280 }),
    '高清第二段4秒蓝.mp4',
  )

  const first = await composeFinalOk(base, {
    expectedVersion: await taskVersionOf(base),
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertLowComposition(first)
  const firstBytes = await assertPublished(base, first.composition)

  return { composition: first.composition, bytes: firstBytes, firstVersionId }
}

async function replaceFirstClip(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  first: CompositionView,
  firstVersionId: string,
) {
  const replaced = await uploadClip(
    base,
    0,
    syntheticClip({ color: 'red', seconds: 4, width: 720, height: 1280 }),
    '更换高清首段4秒红.mp4',
  )
  const replacementVersionId = replaced.segments[0]?.activeVersionId
  assert.ok(replacementVersionId)
  assert.equal(replaced.segments[0]?.versionNumber, 2)
  assertHistoricalAfterFirstReplacement(
    await readFinalState(base),
    first,
    firstVersionId,
    replacementVersionId,
  )

  const uploadsWhileBlocked = platformUploadCreates(platform)
  assertJmError(
    await composeFinal(base, {
      expectedVersion: await taskVersionOf(base),
      licenseAuthorized: true,
      watermarkErase: false,
    }),
    base.group,
    409,
    'JM_SEGMENT_REVIEW_REQUIRED',
  )
  assert.equal(platformUploadCreates(platform), uploadsWhileBlocked)
  assert.equal((await readFinalState(base)).compositions[0]?.output.width, 480)
}

export async function runLowDefinitionScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
  restart?: Restart,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-final-low-definition', {
    segments: [{ text: LINE }, { text: LINE }],
  })
  const first = await publishLowDefinition(base, platform)
  await replaceFirstClip(base, platform, first.composition, first.firstVersionId)
  await reviewPassed(base, 0)
  const second = await composeFinalOk(base, {
    expectedVersion: await taskVersionOf(base),
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertHighRecomposition(second)
  assert.notEqual(second.composition.output.sha256, first.composition.output.sha256)
  const secondBytes = await assertPublished(base, second.composition)
  const afterSecond = await readFinalState(base)
  assert.deepEqual(
    afterSecond.compositions.map((entry) => [entry.compositionId, entry.output.width, entry.output.height]),
    [
      [second.composition.compositionId, 720, 1280],
      [first.composition.compositionId, 480, 854],
    ],
  )
  await assertCompositionArchive(base, first.composition, first.bytes)
  await assertCompositionArchive(base, second.composition, secondBytes)
  await assertRestartReadback(base, first, { composition: second.composition, bytes: secondBytes }, restart)
  assert.equal(paidModelCalls(base), 0)
}
