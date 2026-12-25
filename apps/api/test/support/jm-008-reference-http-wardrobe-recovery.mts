import assert from 'node:assert/strict'
import { sha256Hex } from './assets-http-flow.mts'
import { assertJmError } from './jm-http-flow.mts'
import { errorMessage, getTourTask } from './jm-007-tour-http-flow.mts'
import { extractionOf } from './jm-008-reference-http-assert.mts'
import {
  extractWardrobe,
  freezeSegment,
  readReferences,
  referencesOf,
  segmentDeps,
  sourceVersionIdOf,
  syntheticPng,
  syntheticVideo,
  uploadFirstSegmentBytes,
  type ReferenceBase,
} from './jm-008-reference-http-flow.mts'
import type {
  WardrobeProgress,
  WardrobeReExtracted,
  WardrobeSecond,
} from './jm-008-reference-http-wardrobe-state.mts'

export async function assertWardrobeQualityRejections(
  base: ReferenceBase,
  state: WardrobeSecond,
): Promise<WardrobeProgress> {
  const latestTask = await getTourTask(base, state.task.id)
  base.mediaSimulator.setFrameFixture(state.sourceVersionA, {
    bytes: state.frameA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
    fail: { code: 'LOW_QUALITY' },
  })
  const lowQuality = await extractWardrobe(base, state.task.id, {
    expectedVersion: latestTask.version,
    crop: { x: 120, y: 280, width: 440, height: 440 },
  })
  assertJmError(lowQuality, base.group, 422, 'JM_WARDROBE_LOW_QUALITY')
  assert.match(errorMessage(lowQuality), /首段没有检测到足够清楚的单人上衣画面/u)
  assert.match(errorMessage(lowQuality), /重新选取/u)
  const afterLow = await getTourTask(base, state.task.id)
  assert.equal(afterLow.version, latestTask.version)
  assert.equal(
    referencesOf(await readReferences(base, state.task.id)).first_segment_wardrobe.extraction !== null,
    true,
  )
  assert.equal(
    (
      referencesOf(await readReferences(base, state.task.id)).first_segment_wardrobe.extraction! as Record<
        string,
        unknown
      >
    ).id,
    state.changedCrop.extraction.id,
  )
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 4)

  const tooSmallCrop = await extractWardrobe(base, state.task.id, {
    expectedVersion: latestTask.version,
    crop: { x: 120, y: 280, width: 90, height: 90 },
  })
  assertJmError(tooSmallCrop, base.group, 422, 'JM_WARDROBE_LOW_QUALITY')
  assert.match(errorMessage(tooSmallCrop), /至少 96×96/u)
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 4)
  return { ...state, latestTask }
}

export async function reExtractAfterSourceChange(
  base: ReferenceBase,
  state: WardrobeProgress,
): Promise<WardrobeReExtracted> {
  const secondVideo = syntheticVideo({ width: 720, height: 1280, seconds: 2, color: 'navy' })
  const secondSha = sha256Hex(secondVideo)
  assert.notEqual(secondSha, state.firstSha)
  const secondSourceUpload = await uploadFirstSegmentBytes(base, state.task.id, {
    expectedVersion: state.latestTask.version,
    fileName: 'first-navy.mp4',
    bytes: secondVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(secondSourceUpload.status, 200, secondSourceUpload.text)
  const sourceVersionB = sourceVersionIdOf(base)
  const afterSourceChange = referencesOf(await readReferences(base, state.task.id))
  const changedState = afterSourceChange.first_segment_wardrobe
  assert.equal(changedState.ready, false)
  assert.equal(changedState.stale, true)
  assert.equal(changedState.stale_reason, 'first_segment_changed')
  assert.equal((changedState.source as Record<string, unknown>).sha256, secondSha)
  assert.equal((changedState.source as Record<string, unknown>).platform_version_id, sourceVersionB)

  const frameB = syntheticPng(720, 1280, [200, 220, 240])
  base.mediaSimulator.setFrameFixture(sourceVersionB, {
    bytes: frameB,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const beforeReExtract = await getTourTask(base, state.task.id)
  const reExtract = extractionOf(
    await extractWardrobe(base, state.task.id, {
      expectedVersion: beforeReExtract.version,
      crop: { x: 200, y: 300, width: 320, height: 320 },
    }),
  )
  assert.equal(reExtract.cache_hit, false)
  assert.notEqual(reExtract.extraction.id, state.changedCrop.extraction.id)
  assert.notEqual(reExtract.extraction.cache_key, state.changedCrop.extraction.cache_key)
  assert.equal(reExtract.extraction.source_sha256, secondSha)
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 5)
  assert.deepEqual(reExtract.stale_segment_indexes, [1])
  const afterReExtract = await getTourTask(base, state.task.id)
  const reExtractDep = segmentDeps(afterReExtract, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(reExtractDep.extraction_id, reExtract.extraction.id)
  assert.equal(reExtractDep.stale, true)
  assert.equal(reExtractDep.stale_reason, 'first_segment_wardrobe_changed')
  return { ...state, reExtract, afterReExtract }
}

export async function freezeAndReextractWardrobe(
  base: ReferenceBase,
  state: WardrobeReExtracted,
): Promise<number> {
  const frozenTask = await freezeSegment(base, state.afterReExtract, 1)
  const frozenVersion = frozenTask.version
  const frozenExtract = extractionOf(
    await extractWardrobe(base, state.task.id, {
      expectedVersion: frozenVersion,
      crop: { x: 120, y: 280, width: 440, height: 440 },
    }),
  )
  assert.equal(frozenExtract.task_version, frozenVersion)
  assert.deepEqual(frozenExtract.used_segment_indexes, [])
  assert.deepEqual(frozenExtract.frozen_affected_indexes, [1])
  assert.deepEqual(frozenExtract.stale_segment_indexes, [])
  assert.deepEqual(frozenExtract.unchanged_segment_indexes, [0, 1, 2])
  const afterFrozen = await getTourTask(base, state.task.id)
  assert.equal(afterFrozen.version, frozenVersion)
  assert.equal(
    (segmentDeps(afterFrozen, 1).first_segment_wardrobe as Record<string, unknown>).extraction_id,
    state.reExtract.extraction.id,
  )
  return frozenVersion
}

export async function backToFirstWardrobeSource(
  base: ReferenceBase,
  state: WardrobeReExtracted,
  frozenVersion: number,
): Promise<void> {
  const backToA = await uploadFirstSegmentBytes(base, state.task.id, {
    expectedVersion: frozenVersion,
    fileName: 'first-teal-again.mp4',
    bytes: state.firstVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(backToA.status, 200, backToA.text)
  const sourceVersionA2 = sourceVersionIdOf(base)
  base.mediaSimulator.setFrameFixture(sourceVersionA2, {
    bytes: state.frameA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const afterBack = await getTourTask(base, state.task.id)
  const backExtract = extractionOf(
    await extractWardrobe(base, state.task.id, {
      expectedVersion: afterBack.version,
      crop: { x: 200, y: 300, width: 320, height: 320 },
    }),
  )
  assert.equal(backExtract.cache_hit, true)
  assert.equal(backExtract.extraction.id, state.changedCrop.extraction.id)
  assert.equal(backExtract.task_version, afterBack.version)
  assert.deepEqual(backExtract.frozen_affected_indexes, [1])
  assert.deepEqual(backExtract.used_segment_indexes, [])
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 5)
}
