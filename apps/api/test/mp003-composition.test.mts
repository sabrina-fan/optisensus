import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  requestSemanticDigestV3,
  validateJobRequestV3,
  type MediaV3ContentType,
  type PlatformContext,
  type ReadGrantV3,
  type WriteGrantV3,
} from '../src/mp-003-contract.ts'
import { buildConcatJob, planConcat, selectShots, type ShotSpec } from '../src/mp-003-composition.ts'

const shotA: ShotSpec = {
  shotId: 'shot-1',
  assetVersionId: 'demo-002',
  objectVersion: 'seg-1',
  sha256: 'a'.repeat(64),
  byteSize: 8192,
  width: 1920,
  height: 1080,
  fps: { numerator: 30, denominator: 1 },
  hasAudio: true,
}

const shotB: ShotSpec = {
  ...shotA,
  shotId: 'shot-2',
  objectVersion: 'seg-2',
  sha256: 'b'.repeat(64),
  byteSize: 9216,
}

const shotC: ShotSpec = {
  shotId: 'shot-3',
  assetVersionId: 'demo-002',
  objectVersion: 'seg-3',
  sha256: 'c'.repeat(64),
  byteSize: 4096,
  width: 1280,
  height: 720,
  fps: { numerator: 24, denominator: 1 },
  hasAudio: true,
}

const context: PlatformContext = {
  clientId: 'example-app',
  environment: 'test',
  tenantId: 'tenant-1',
  namespace: 'wb:ic',
  actorId: 'user-1',
  traceId: 'trace-1',
}

function grantFor(shot: ShotSpec, expiresAt = '2030-01-01T00:05:00Z'): ReadGrantV3 {
  return {
    role: 'source',
    url: `https://cos.example.invalid/${shot.objectVersion}.mp4`,
    expiresAt,
    sha256: shot.sha256,
    byteSize: shot.byteSize,
    objectVersion: shot.objectVersion,
  }
}

const writeGrant: WriteGrantV3 = {
  url: 'https://cos.example.invalid/concat.mp4',
  expiresAt: '2030-01-01T00:05:00Z',
  maxBytes: 1_048_576,
  contentType: 'video/mp4',
}

function assertFailure(result: { readonly ok: boolean }, code: string): void {
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal((result as { readonly code?: string }).code, code)
}

test('镜头选择保持分镜顺序并拒绝重复、未知和空选择', () => {
  const all = [shotA, shotB, shotC]
  const selected = selectShots(all, ['shot-3', 'shot-1'])
  assert.equal(selected.ok, true)
  if (selected.ok)
    assert.deepEqual(
      selected.shots.map((shot) => shot.shotId),
      ['shot-1', 'shot-3'],
    )
  const full = selectShots(all)
  assert.equal(full.ok, true)
  if (full.ok)
    assert.deepEqual(
      full.shots.map((shot) => shot.shotId),
      ['shot-1', 'shot-2', 'shot-3'],
    )
  assertFailure(selectShots([]), 'NO_SHOTS')
  assertFailure(selectShots(all, []), 'NO_SHOTS')
  assertFailure(selectShots(all, ['shot-1', 'shot-1']), 'DUPLICATE_SELECTION')
  assertFailure(selectShots(all, ['missing']), 'UNKNOWN_SHOT')
  assertFailure(selectShots([shotA, { ...shotA }]), 'DUPLICATE_SHOT')
})

test('同规格自动直拼，混合规格或多裁切目标转码', () => {
  const copy = planConcat([shotA, { ...shotB, fps: { numerator: 60, denominator: 2 } }])
  assert.equal(copy.ok, true)
  if (copy.ok) assert.deepEqual(copy.plan.output, { mode: 'copy', format: 'mp4' })
  const explicitCopy = planConcat([shotA, shotB], { mode: 'copy' })
  assert.equal(explicitCopy.ok, true)

  const mixed = planConcat([shotA, shotC])
  assertFailure(mixed, 'TARGET_REQUIRED')
  const transcode = planConcat([shotA, shotC], {
    mode: 'transcode',
    width: 1280,
    height: 720,
    fps: 30,
    fit: 'contain',
  })
  assert.equal(transcode.ok, true)
  if (transcode.ok) {
    assert.deepEqual(transcode.plan.output, {
      mode: 'transcode',
      format: 'mp4',
      width: 1280,
      height: 720,
      fps: 30,
      fit: 'contain',
    })
  }
  const cropped = planConcat([shotA, shotC], {
    mode: 'auto',
    width: 640,
    height: 360,
    fps: 30,
    fit: 'stretch',
    crop: { x: 0, y: 0, width: 640, height: 360 },
  })
  assert.equal(cropped.ok, true)
  if (cropped.ok) {
    assert.equal(cropped.plan.output.mode, 'transcode')
    if (cropped.plan.output.mode === 'transcode') {
      assert.deepEqual(cropped.plan.output.crop, { x: 0, y: 0, width: 640, height: 360 })
    }
  }
  assertFailure(
    planConcat([shotA, shotB], { mode: 'copy', crop: { x: 0, y: 0, width: 640, height: 360 } }),
    'COPY_WITH_CROP_UNSUPPORTED',
  )
  assertFailure(planConcat([shotA, shotC], { mode: 'copy' }), 'INCOMPATIBLE_COPY')
})

test('拼接规划校验镜头数量、裁切边界与目标规格', () => {
  assertFailure(planConcat([shotA]), 'TOO_FEW_SHOTS')
  assertFailure(
    planConcat(Array.from({ length: 9 }, (_, index) => ({ ...shotA, shotId: `s-${index}` }))),
    'TOO_MANY_SHOTS',
  )
  assertFailure(planConcat([shotA, { ...shotB, sha256: 'bad' }]), 'INVALID_SHOT')
  assertFailure(
    planConcat([shotA, shotC], {
      mode: 'transcode',
      width: 640,
      height: 360,
      fps: 30,
      crop: { x: 1000, y: 0, width: 640, height: 360 },
    }),
    'INVALID_CROP',
  )
  assertFailure(
    planConcat([shotA, shotC], {
      width: 640,
      height: 360,
      fps: 30,
      crop: { x: 0, y: 0, width: 641, height: 360 },
    }),
    'INVALID_CROP',
  )
  assertFailure(planConcat([shotA, shotC], { width: 641, height: 360, fps: 30 }), 'INVALID_TARGET')
  assertFailure(planConcat([shotA, shotC], { width: 640, height: 360, fps: 121 }), 'INVALID_TARGET')
  assertFailure(
    planConcat([shotA, shotC], { width: 640, height: 360, fps: 30, fit: 'cover' as unknown as 'contain' }),
    'INVALID_TARGET',
  )
})

test('通用拼接请求复用授权与 v3 校验，无工作台分支', () => {
  const built = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-1',
    assetVersionId: 'demo-002',
    shots: [shotA, shotB],
    readGrantFor: (shot) => grantFor(shot),
    writeGrant,
  })
  assert.equal(built.ok, true)
  if (built.ok) {
    assert.equal(built.request.contractVersion, '0.3.0')
    assert.equal(built.request.operation, 'media.concat')
    assert.deepEqual(built.request.output, { mode: 'copy', format: 'mp4' })
    assert.deepEqual(
      built.request.transfer.readGrants.map((grant) => grant.objectVersion),
      ['seg-1', 'seg-2'],
    )
    assert.deepEqual(validateJobRequestV3(built.request), [])
    assert.deepEqual(built.plan.output, { mode: 'copy', format: 'mp4' })
  }

  const reordered = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-1',
    assetVersionId: 'demo-002',
    shots: [shotA, shotB],
    selectedShotIds: ['shot-2', 'shot-1'],
    readGrantFor: (shot) => grantFor(shot),
    writeGrant,
  })
  assert.equal(reordered.ok, true)
  const original = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-1',
    assetVersionId: 'demo-002',
    shots: [shotA, shotB],
    readGrantFor: (shot) => grantFor(shot),
    writeGrant,
  })
  assert.equal(original.ok, true)
  if (built.ok && reordered.ok && original.ok) {
    assert.deepEqual(
      built.request.transfer.readGrants.map((grant) => grant.objectVersion),
      ['seg-1', 'seg-2'],
    )
    // selectShots 始终按分镜顺序输出，选择顺序不会改写源数组顺序。
    assert.deepEqual(
      reordered.request.transfer.readGrants.map((grant) => grant.objectVersion),
      ['seg-1', 'seg-2'],
    )
    assert.equal(requestSemanticDigestV3(built.request), requestSemanticDigestV3(original.request))
  }
})

test('拼接请求按镜头顺序生成摘要并拒绝授权不匹配或错误输出类型', () => {
  const ordered = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-2',
    assetVersionId: 'demo-002',
    shots: [shotA, shotB],
    readGrantFor: (shot) => grantFor(shot),
    writeGrant,
  })
  const reversed = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-2',
    assetVersionId: 'demo-002',
    shots: [shotB, shotA],
    readGrantFor: (shot) => grantFor(shot),
    writeGrant,
  })
  assert.equal(ordered.ok, true)
  assert.equal(reversed.ok, true)
  if (ordered.ok && reversed.ok) {
    assert.notEqual(requestSemanticDigestV3(ordered.request), requestSemanticDigestV3(reversed.request))
  }

  const mismatched = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-3',
    assetVersionId: 'demo-002',
    shots: [shotA, shotB],
    readGrantFor: (shot) => ({ ...grantFor(shot), objectVersion: 'other-version' }),
    writeGrant,
  })
  assertFailure(mismatched, 'GRANT_SOURCE_MISMATCH')

  const wrongType = buildConcatJob({
    context,
    idempotencyKey: 'concat-plan-4',
    assetVersionId: 'demo-002',
    shots: [shotA, shotB],
    readGrantFor: (shot) => grantFor(shot),
    writeGrant: { ...writeGrant, contentType: 'audio/wav' as MediaV3ContentType },
  })
  assertFailure(wrongType, 'INVALID_REQUEST')
})
