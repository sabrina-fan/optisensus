import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { SegmentBase } from './jm-013-segment-review-fixtures.mts'
import { assertJmError } from './jm-013-segment-review-fixtures.mts'
import {
  composeFinal,
  platformUploadCreates,
  readFinalState,
  taskVersionOf,
} from './jm-014-composition-fixtures.mts'
import { assertPolicy } from './jm-014-composition-asserts.mts'

export async function assertInitialState(base: SegmentBase): Promise<void> {
  const initial = await readFinalState(base)
  assertPolicy(initial)
  assert.equal(initial.taskId, base.task.id)
  assert.equal(initial.ready, false)
  assert.equal(initial.taskStatus, 'draft')
  assert.equal(initial.blockers.length, 2)
  assert.ok(initial.blockers.every((blocker) => blocker.code === 'missing_video'))
  assert.ok(initial.blockers[0]?.message.includes('第1段还没有视频'))
  assert.ok(initial.blockers[1]?.message.includes('第2段还没有视频'))
  assert.equal(initial.compositions.length, 0)
  assert.equal(initial.currentCompositionId, null)
  assert.equal(initial.segments.length, 2)
  assert.ok(
    initial.segments.every((segment) => segment.activeVersionId === null && segment.state === 'unreviewed'),
  )
}

export async function assertLicenseAndReviewGates(
  base: SegmentBase,
  platform: AssetsPlatformStub,
): Promise<void> {
  const version = await taskVersionOf(base)
  const uploadsBefore = platformUploadCreates(platform)
  const cases: Array<[unknown, number, string]> = [
    [{ expectedVersion: version }, 400, 'INVALID_JM_INPUT'],
    [{ expectedVersion: version, licenseAuthorized: false }, 403, 'JM_WATERMARK_LICENSE_REQUIRED'],
    [
      { expectedVersion: version, licenseAuthorized: true, watermarkErase: true },
      403,
      'JM_WATERMARK_ERASE_FORBIDDEN',
    ],
    [
      { expectedVersion: version, licenseAuthorized: true, watermarkErase: false, ownerNamespace: 'x' },
      400,
      'INVALID_JM_INPUT',
    ],
  ]
  for (const [body, status, code] of cases) {
    assertJmError(await composeFinal(base, body), base.group, status, code)
  }
  const gated = await composeFinal(base, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertJmError(gated, base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.ok(String((gated.body as { message?: string }).message).includes('第1段还没有视频'))
  assert.equal(platformUploadCreates(platform), uploadsBefore, '授权或复核门禁不得上传成片')
}
