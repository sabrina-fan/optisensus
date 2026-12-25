import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  LINE,
  assertJmError,
  ctxRequest,
  resetReviewScenarios,
  setupSegmentBase,
  wavBytes,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import {
  assertCompositionOutput,
  assertPolicy,
  assertStoredOutputFile,
} from './jm-014-composition-asserts.mts'
import {
  archivedDownloadBytes,
  composeFinal,
  composeFinalOk,
  finalCompositionsPath,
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
} from './jm-014-composition-fixtures.mts'
import { sha256Of, syntheticClip } from './jm-014-composition-media.mts'

const COLORS = [
  { atSeconds: 0.5, color: 'red' as const },
  { atSeconds: 4.5, color: 'blue' as const },
]

type FirstComposition = { composition: CompositionView }

async function assertStaleVersionConflict(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  first: FirstComposition,
  versionBefore: number,
): Promise<void> {
  const uploadsBefore = platformUploadCreates(platform)
  const holdsBefore = platform.holdEvents.length
  const staleVersion = versionBefore > 1 ? versionBefore - 1 : versionBefore + 1
  assertJmError(
    await composeFinal(base, {
      expectedVersion: staleVersion,
      licenseAuthorized: true,
      watermarkErase: false,
    }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  assert.equal(platformUploadCreates(platform), uploadsBefore)
  assert.equal(platform.holdEvents.length, holdsBefore)
  const state = await readFinalState(base)
  assert.equal(state.compositions.length, 1)
  assert.equal(state.currentCompositionId, first.composition.compositionId)
  assert.equal(state.compositions[0]?.isCurrent, true)
  assert.equal((await projectAssets(base)).length, 1)
  assert.equal((await projectArchiveIds(base)).length, 1)
}

async function assertOldOutputIntact(
  base: SegmentBase,
  first: FirstComposition,
  firstBytes: Buffer,
): Promise<void> {
  const transfer = await readFinalBytes(base, first.composition.compositionId, 'transfer')
  assert.equal(sha256Of(transfer.bytes), first.composition.output.sha256)
  assert.ok(transfer.bytes.equals(firstBytes))
  const downloaded = await archivedDownloadBytes(
    base,
    first.composition.archive.archiveId,
    first.composition.archive.itemId,
  )
  assert.ok(downloaded.equals(firstBytes), '失败后旧归档下载内容应保持不变')
}

async function assertPlatformFailureKeepsOld(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  first: FirstComposition,
  firstBytes: Buffer,
  kind: 'hold' | 'complete',
): Promise<void> {
  const uploadsBefore = platformUploadCreates(platform)
  const holdsBefore = platform.holdEvents.length
  platform.failNext(kind)
  const version = await taskVersionOf(base)
  const response = await composeFinal(base, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertJmError(response, base.group, 503, 'PLATFORM_UNAVAILABLE')
  assert.equal(platformUploadCreates(platform), uploadsBefore + 1)
  if (kind === 'hold') {
    assert.equal(platform.holdEvents.length, holdsBefore + 1)
    assert.ok(platform.holdEvents.some((event) => event.action === 'acquire' && event.outcome === 'fault'))
  } else {
    assert.equal(platform.holdEvents.length, holdsBefore)
  }
  const state = await readFinalState(base)
  assert.equal(state.compositions.length, 1)
  assert.equal(state.currentCompositionId, first.composition.compositionId)
  assert.equal(state.compositions[0]?.isCurrent, true)
  assert.equal((await projectAssets(base)).length, 1)
  assert.equal((await projectArchiveIds(base)).length, 1)
  await assertOldOutputIntact(base, first, firstBytes)
}

async function assertAudioOnlyFailure(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  first: FirstComposition,
  firstBytes: Buffer,
  seg1V1: string,
): Promise<{ seg1V2: string }> {
  const uploaded = await uploadClip(base, 1, wavBytes(180, 2.4), '纯音频片段.mp4')
  const seg1V2 = uploaded.segments[1]?.activeVersionId
  assert.ok(seg1V2)
  assert.notEqual(seg1V2, seg1V1)
  assert.equal(uploaded.segments[1]?.versionNumber, 2)
  const reviewed = await reviewPassed(base, 1)
  assert.equal(reviewed.ready, true)
  const before = await readFinalState(base)
  assertPolicy(before)
  assert.equal(before.ready, true)
  assert.equal(before.currentCompositionId, null)
  assert.equal(before.compositions.length, 1)
  assert.equal(before.compositions[0]?.isCurrent, false)
  assert.equal(before.compositions[0]?.historicalReason, 'segment_changed')
  assert.deepEqual(before.compositions[0]?.staleSegments, [
    {
      index: 1,
      composedVersionId: seg1V1,
      composedVersionNumber: 1,
      activeVersionId: seg1V2,
      activeVersionNumber: 2,
    },
  ])
  const uploadsBefore = platformUploadCreates(platform)
  const version = await taskVersionOf(base)
  const rejected = await composeFinal(base, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertJmError(rejected, base.group, 422, 'JM_COMPOSITION_MEDIA_INVALID')
  const message = String((rejected.body as { message?: string }).message)
  assert.ok(message.includes('第2段'), `错误信息应指出第2段: ${message}`)
  assert.ok(message.includes('视频'), `错误信息应说明缺少视频: ${message}`)
  assert.equal(platformUploadCreates(platform), uploadsBefore, '输入校验失败不得上传成片')
  const after = await readFinalState(base)
  assert.equal(after.compositions.length, 1)
  assert.equal(after.currentCompositionId, null)
  assert.equal((await projectAssets(base)).length, 1)
  assert.equal((await projectArchiveIds(base)).length, 1)
  await assertOldOutputIntact(base, first, firstBytes)
  return { seg1V2 }
}

async function assertGrantBoundaries(base: SegmentBase, compositionId: string): Promise<void> {
  const root = `${finalCompositionsPath(base.group, base.project.id, base.task.id)}/${compositionId}/read-grants`
  assertJmError(
    await ctxRequest(base, 'POST', root, { purpose: 'edit' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', root, { purpose: 'preview', extra: true }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(
      base,
      'POST',
      `${finalCompositionsPath(base.group, base.project.id, base.task.id)}/jmc_missing/read-grants`,
      {
        purpose: 'preview',
      },
    ),
    base.group,
    404,
    'JM_COMPOSITION_NOT_FOUND',
  )
}

export async function runFailureScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-final-failure', {
    segments: [{ text: LINE }, { text: LINE }],
  })
  const red4 = syntheticClip({ color: 'red', seconds: 4 })
  const blue4 = syntheticClip({ color: 'blue', seconds: 4 })
  await uploadReviewedClip(base, 0, red4, '第一段4秒红.mp4')
  const reviewed1 = await uploadReviewedClip(base, 1, blue4, '第二段4秒蓝.mp4')
  const seg1V1 = reviewed1.segments[1]?.activeVersionId
  assert.ok(seg1V1)
  const versionBefore = await taskVersionOf(base)
  const first = await composeFinalOk(base, {
    expectedVersion: versionBefore,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertCompositionOutput(first.composition, {
    taskId: base.task.id,
    versionNumber: 1,
    durationSeconds: 8,
    frameCount: 192,
    durations: [4, 4],
    versionNumbers: [1, 1],
  })
  const firstBytes = await assertStoredOutputFile(base, first.composition, {
    durationSeconds: 8,
    colors: COLORS,
  })
  await assertStaleVersionConflict(base, platform, first, versionBefore)
  await assertPlatformFailureKeepsOld(base, platform, first, firstBytes, 'hold')
  await assertPlatformFailureKeepsOld(base, platform, first, firstBytes, 'complete')
  const { seg1V2 } = await assertAudioOnlyFailure(base, platform, first, firstBytes, seg1V1)
  const restore = await ctxRequest(base, 'POST', segmentPathOf(base, 1, 'restore'), { versionId: seg1V1 })
  assert.equal(restore.status, 200, `恢复片段版本响应异常: ${restore.text}`)
  const restored = await readFinalState(base)
  assert.equal(restored.ready, true)
  assert.equal(restored.currentCompositionId, first.composition.compositionId)
  assert.equal(restored.compositions[0]?.isCurrent, true)
  assert.equal(restored.compositions[0]?.historicalReason, null)
  assert.deepEqual(restored.compositions[0]?.staleSegments, [])
  assert.equal(restored.segments[1]?.activeVersionId, seg1V1)
  assert.equal(restored.segments[1]?.versionNumber, 1)
  assert.equal(seg1V2.length > 0, true)
  await assertGrantBoundaries(base, first.composition.compositionId)
  await assertOldOutputIntact(base, first, firstBytes)
  assert.equal(paidModelCalls(base), 0)
}
