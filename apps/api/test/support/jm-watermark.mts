import assert from 'node:assert/strict'
import {
  LINE,
  assertJmError,
  resetReviewScenarios,
  setupSegmentBase,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import {
  composeFinal,
  composeFinalOk,
  paidModelCalls,
  readFinalState,
  taskVersionOf,
  uploadClip,
  reviewPassed,
  platformUploadCreates,
  readFinalBytes,
  archivedDownloadBytes,
} from './jm-014-composition-fixtures.mts'
import { assertComposedClip, sha256Of } from './jm-014-composition-media.mts'
import { markedClip, assertMark } from './jm-watermark-clip.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'

const keep = {
  licenseAuthorized: false,
  watermarkMode: 'preserve',
  materialAuthorized: true,
  watermarkErase: false,
}
async function checkGates(base: SegmentBase) {
  const expectedVersion = await taskVersionOf(base)
  const count = platformUploadCreates(base.platform)
  const cases: [Record<string, unknown>, number, string][] = [
    [{ licenseAuthorized: false }, 403, 'JM_WATERMARK_LICENSE_REQUIRED'],
    [{ ...keep, materialAuthorized: false }, 403, 'JM_MATERIAL_LICENSE_REQUIRED'],
    [{ ...keep, materialAuthorized: undefined }, 403, 'JM_MATERIAL_LICENSE_REQUIRED'],
    [{ ...keep, licenseAuthorized: true }, 400, 'INVALID_JM_INPUT'],
    [{ ...keep, watermarkMode: 'erase' }, 400, 'INVALID_JM_INPUT'],
    [{ ...keep, watermarkErase: true }, 403, 'JM_WATERMARK_ERASE_FORBIDDEN'],
    [keep, 409, 'JM_SEGMENT_REVIEW_REQUIRED'],
  ]
  for (const [body, status, code] of cases)
    assertJmError(await composeFinal(base, { expectedVersion, ...body }), base.group, status, code)
  assert.equal(platformUploadCreates(base.platform), count)
}
async function original(base: SegmentBase, restart: () => Promise<PermissionContext>) {
  const bytes = markedClip()
  await uploadClip(base, 0, bytes, '渠道样片.mp4')
  await checkGates(base)
  await reviewPassed(base, 0)
  const expectedVersion = await taskVersionOf(base)
  const calls = base.simulator.requests.length
  const { composition } = await composeFinalOk(base, { expectedVersion, ...keep })
  assert.deepEqual(composition.license, {
    officialWatermarkFree: false,
    provider: 'source_material',
    watermarkErase: false,
    materialAuthorized: true,
    watermarkMode: 'preserve',
    confirmedAt: composition.createdAt,
  })
  assert.equal(composition.sourceSegments[0]?.sha256, sha256Of(bytes))
  assertJmError(
    await composeFinal(base, { expectedVersion: expectedVersion - 1, ...keep }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  base.ctx = await restart()
  const list = (await readFinalState(base)).compositions
  assert.equal(list.length, 1)
  assert.deepEqual(list[0]?.license, composition.license)
  const preview = await readFinalBytes(base, composition.compositionId, 'preview')
  const download = await readFinalBytes(base, composition.compositionId, 'transfer')
  assert.equal(sha256Of(download.bytes), composition.output.sha256)
  assert.ok(preview.bytes.equals(download.bytes))
  assert.ok(
    (await archivedDownloadBytes(base, composition.archive.archiveId, composition.archive.itemId)).equals(
      download.bytes,
    ),
  )
  assertComposedClip(download.bytes, { durationSeconds: 4, colors: [{ atSeconds: 2, color: 'red' }] })
  assertMark(download.bytes)
  const next = await composeFinalOk(base, { expectedVersion, ...keep })
  assert.equal(next.composition.versionNumber, 2)
  const history = (await readFinalState(base)).compositions
  assert.equal(history[1]?.status, 'historical')
  assert.deepEqual(history[1]?.license, composition.license)
  assert.equal(history[1]?.output.sha256, composition.output.sha256)
  assert.equal(base.simulator.requests.length, calls)
  assert.equal(paidModelCalls(base), 0)
}
export async function runWatermark(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
  restart: () => Promise<PermissionContext>,
) {
  for (const kind of ['narration', 'tour']) {
    resetReviewScenarios(simulator)
    const base = await setupSegmentBase(ctx, platform, simulator, 'jm-mark-' + kind, {
      segments: [{ text: LINE }],
      taskOverrides: { kind },
    })
    assert.equal(base.task.kind, kind)
    await original(base, restart)
    ctx = base.ctx
  }
}
