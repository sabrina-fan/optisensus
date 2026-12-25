import assert from 'node:assert/strict'
import { sha256Hex } from './assets-http-flow.mts'
import { assertJmError, createTask, fetchGrant, taskBody, taskOf } from './jm-http-flow.mts'
import { getTourTask } from './jm-007-tour-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { extractionOf } from './jm-008-reference-http-assert.mts'
import {
  asAccount,
  createTourWithOutfits,
  extractWardrobe,
  pngSize,
  readReferences,
  referenceBodyOf,
  referencesOf,
  segmentDeps,
  sourceVersionIdOf,
  syntheticPng,
  syntheticVideo,
  uploadFirstSegmentBytes,
  wardrobeReadGrant,
  type ReferenceBase,
} from './jm-008-reference-http-flow.mts'
import {
  assertWardrobeQualityRejections,
  backToFirstWardrobeSource,
  freezeAndReextractWardrobe,
  reExtractAfterSourceChange,
} from './jm-008-reference-http-wardrobe-recovery.mts'
import type {
  WardrobeExtracted,
  WardrobeFirst,
  WardrobeSecond,
  WardrobeSetup,
} from './jm-008-reference-http-wardrobe-state.mts'

async function setupWardrobeScenario(base: ReferenceBase): Promise<WardrobeSetup> {
  const narration = taskOf(await createTask(base.ctx, base.group, base.project.id, taskBody()), 201)
  const narrationRefs = referencesOf(await readReferences(base, narration.id))
  assert.equal(narrationRefs.first_segment_wardrobe.enabled, false)
  assert.deepEqual(narrationRefs.first_segment_wardrobe.usages, [])
  assertJmError(
    await extractWardrobe(base, narration.id, { expectedVersion: 1 }),
    base.group,
    409,
    'JM_WARDROBE_NOT_ENABLED',
  )

  const task = await createTourWithOutfits(base)
  assert.equal(task.version, 2)
  assertJmError(
    await extractWardrobe(base, task.id, { expectedVersion: 2 }),
    base.group,
    409,
    'JM_FIRST_SEGMENT_REQUIRED',
  )

  const firstVideo = syntheticVideo({ width: 720, height: 1280, seconds: 2, color: 'teal' })
  const firstSha = sha256Hex(firstVideo)
  const uploaded = await uploadFirstSegmentBytes(base, task.id, {
    expectedVersion: 2,
    fileName: 'first-teal.mp4',
    bytes: firstVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploaded.status, 200, uploaded.text)
  const sourceVersionA = sourceVersionIdOf(base)
  const frameA = syntheticPng(720, 1280, [240, 240, 240])
  base.mediaSimulator.setFrameFixture(sourceVersionA, {
    bytes: frameA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  return { task, firstVideo, firstSha, sourceVersionA, frameA }
}

async function extractFirstWardrobe(base: ReferenceBase, setup: WardrobeSetup): Promise<WardrobeExtracted> {
  const before = await getTourTask(base, setup.task.id)
  const executionsBefore = base.mediaSimulator.executions.size
  const firstExtract = extractionOf(
    await extractWardrobe(base, setup.task.id, {
      expectedVersion: before.version,
      crop: { x: 160, y: 320, width: 400, height: 400 },
    }),
  )
  assert.equal(firstExtract.cache_hit, false)
  assert.equal(firstExtract.task_version, before.version + 1)
  assert.deepEqual(firstExtract.used_segment_indexes, [1])
  assert.deepEqual(firstExtract.frozen_affected_indexes, [])
  assert.deepEqual(firstExtract.stale_segment_indexes, [])
  assert.deepEqual(firstExtract.unchanged_segment_indexes, [0, 2])
  assert.equal(base.mediaSimulator.executions.size, executionsBefore + 1)
  const extraction = firstExtract.extraction
  assert.match(String(extraction.id), /^jmwe_/u)
  assert.match(String(extraction.cache_key), /^wardrobe-v1-[0-9a-f]{64}$/u)
  assert.equal(extraction.source_version_id, setup.sourceVersionA)
  assert.equal(extraction.source_sha256, setup.firstSha)
  assert.match(String(extraction.crop_version), /^crop-[0-9a-f]{16}$/u)
  assert.deepEqual(extraction.crop_region, { x: 160, y: 320, width: 400, height: 400 })
  assert.equal(typeof extraction.platform_version_id, 'string')
  assert.equal(typeof extraction.image_sha256, 'string')
  assert.ok(Number(extraction.byte_size) > 0)
  assert.equal(extraction.width, 400)
  assert.equal(extraction.height, 400)
  assert.equal(typeof extraction.execution_id, 'string')
  assert.equal(typeof extraction.extracted_at, 'string')
  const quality = extraction.quality as Record<string, unknown>
  assert.equal(quality.frame_width, 720)
  assert.equal(quality.frame_height, 1280)
  assert.equal(quality.output_width, 400)
  assert.equal(quality.output_height, 400)
  assert.equal(quality.scale, 1)
  return {
    ...setup,
    beforeVersion: before.version,
    executionsBefore,
    extraction,
    firstState: firstExtract.first_segment_wardrobe,
  }
}

async function assertFirstWardrobeBound(
  base: ReferenceBase,
  state: WardrobeExtracted,
): Promise<WardrobeFirst> {
  const firstState = state.firstState
  assert.equal(firstState.enabled, true)
  assert.equal(firstState.ready, true)
  assert.equal(firstState.stale, false)
  assert.equal(firstState.stale_reason, null)
  assert.equal((firstState.source as Record<string, unknown>).sha256, state.firstSha)
  assert.equal((firstState.source as Record<string, unknown>).platform_version_id, state.sourceVersionA)
  assert.equal((firstState.extraction as Record<string, unknown>).id, state.extraction.id)
  const usages = firstState.usages as Record<string, unknown>[]
  assert.equal(usages[0]!.index, 1)
  assert.equal(usages[0]!.same_outfit, true)
  assert.equal(usages[0]!.uses_first_segment_wardrobe, true)
  assert.equal(usages[0]!.stale, false)
  assert.equal(usages[0]!.extraction_id, state.extraction.id)
  assert.equal(usages[1]!.index, 2)
  assert.equal(usages[1]!.same_outfit, false)
  assert.equal(usages[1]!.uses_first_segment_wardrobe, false)
  assert.equal(usages[1]!.extraction_id, null)

  const afterFirst = await getTourTask(base, state.task.id)
  assert.equal(afterFirst.version, state.beforeVersion + 1)
  const seg1Dep = segmentDeps(afterFirst, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(seg1Dep.extraction_id, state.extraction.id)
  assert.equal(seg1Dep.source_sha256, state.firstSha)
  assert.equal(seg1Dep.platform_version_id, state.extraction.platform_version_id)
  assert.equal(seg1Dep.stale, false)
  assert.equal(segmentDeps(afterFirst, 2).first_segment_wardrobe, undefined)
  return { ...state, afterFirst }
}

async function assertFirstWardrobeGrantAndCache(base: ReferenceBase, state: WardrobeFirst): Promise<void> {
  const grantBody = referenceBodyOf(await wardrobeReadGrant(base, state.task.id))
  const grant = grantBody.grant as { versionId: string; purpose: string; method: string }
  assert.equal(grant.versionId, state.extraction.platform_version_id)
  assert.equal(grant.purpose, 'preview')
  assert.equal(grant.method, 'GET')
  const grantRead = await fetchGrant(grant as never)
  assert.equal(grantRead.status, 200)
  assert.equal(sha256Hex(grantRead.bytes), state.extraction.image_sha256)
  assert.deepEqual(pngSize(grantRead.bytes), { width: 400, height: 400 })

  const cached = extractionOf(
    await extractWardrobe(base, state.task.id, {
      expectedVersion: state.afterFirst.version,
      crop: { x: 160, y: 320, width: 400, height: 400 },
    }),
  )
  assert.equal(cached.cache_hit, true)
  assert.equal(cached.task_version, state.afterFirst.version)
  assert.equal(cached.extraction.id, state.extraction.id)
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 1)
  assert.deepEqual(cached.stale_segment_indexes, [])
  assert.deepEqual(cached.used_segment_indexes, [1])
}

async function extractWardrobeOnSecondTask(base: ReferenceBase, state: WardrobeFirst): Promise<void> {
  const secondTask = await createTourWithOutfits(base)
  const secondUpload = await uploadFirstSegmentBytes(base, secondTask.id, {
    expectedVersion: 2,
    fileName: 'first-teal-copy.mp4',
    bytes: state.firstVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(secondUpload.status, 200, secondUpload.text)
  const secondBefore = await getTourTask(base, secondTask.id)
  const secondExtract = extractionOf(
    await extractWardrobe(base, secondTask.id, {
      expectedVersion: secondBefore.version,
      crop: { x: 160, y: 320, width: 400, height: 400 },
    }),
  )
  assert.equal(secondExtract.cache_hit, true)
  assert.equal(secondExtract.task_version, secondBefore.version + 1)
  assert.equal(secondExtract.extraction.id, state.extraction.id)
  assert.equal(secondExtract.extraction.cache_key, state.extraction.cache_key)
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 1)
  assert.deepEqual(secondExtract.stale_segment_indexes, [])
  const secondAfter = await getTourTask(base, secondTask.id)
  assert.equal(
    (segmentDeps(secondAfter, 1).first_segment_wardrobe as Record<string, unknown>).extraction_id,
    state.extraction.id,
  )
}

async function extractWithChangedCrop(base: ReferenceBase, state: WardrobeFirst): Promise<WardrobeSecond> {
  const changedCrop = extractionOf(
    await extractWardrobe(base, state.task.id, {
      expectedVersion: state.afterFirst.version,
      crop: { x: 200, y: 300, width: 320, height: 320 },
    }),
  )
  assert.equal(changedCrop.cache_hit, false)
  assert.equal(changedCrop.task_version, state.afterFirst.version + 1)
  assert.notEqual(changedCrop.extraction.id, state.extraction.id)
  assert.notEqual(changedCrop.extraction.cache_key, state.extraction.cache_key)
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 2)
  assert.deepEqual(changedCrop.stale_segment_indexes, [1])
  const changedCropAfter = await getTourTask(base, state.task.id)
  const changedDep = segmentDeps(changedCropAfter, 1).first_segment_wardrobe as Record<string, unknown>
  assert.equal(changedDep.extraction_id, changedCrop.extraction.id)
  assert.equal(changedDep.stale, true)
  assert.equal(changedDep.stale_reason, 'first_segment_wardrobe_changed')
  return { ...state, changedCrop }
}

async function extractWardrobeForEditor(base: ReferenceBase, state: WardrobeSecond): Promise<void> {
  const editor = await createActiveAccount(
    base.ctx,
    `jm-008-wardrobe-editor-${Date.now()}@example.test`,
    'JM008 服装编辑',
  )
  const editorInvite = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    editor.email,
    'member',
  )
  await acceptInvitation(base.ctx, editor.cookie, editorInvite)
  const editorBase = asAccount(base, editor)
  const editorTask = await createTourWithOutfits(editorBase)
  const editorUpload = await uploadFirstSegmentBytes(editorBase, editorTask.id, {
    expectedVersion: 2,
    fileName: 'first-teal-editor.mp4',
    bytes: state.firstVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(editorUpload.status, 200, editorUpload.text)
  const sourceVersionEditor = sourceVersionIdOf(base)
  base.mediaSimulator.setFrameFixture(sourceVersionEditor, {
    bytes: state.frameA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const editorBefore = await getTourTask(editorBase, editorTask.id)
  const editorExtract = extractionOf(
    await extractWardrobe(editorBase, editorTask.id, {
      expectedVersion: editorBefore.version,
      crop: { x: 160, y: 320, width: 400, height: 400 },
    }),
  )
  assert.equal(editorExtract.cache_hit, false)
  assert.notEqual(editorExtract.extraction.id, state.extraction.id)
  assert.notEqual(editorExtract.extraction.cache_key, state.extraction.cache_key)
  assert.equal(base.mediaSimulator.executions.size, state.executionsBefore + 3)
}

export async function wardrobeExtractionScenario(base: ReferenceBase): Promise<void> {
  const setup = await setupWardrobeScenario(base)
  const extracted = await extractFirstWardrobe(base, setup)
  const first = await assertFirstWardrobeBound(base, extracted)
  await assertFirstWardrobeGrantAndCache(base, first)
  await extractWardrobeOnSecondTask(base, first)
  const second = await extractWithChangedCrop(base, first)
  await extractWardrobeForEditor(base, second)
  const progress = await assertWardrobeQualityRejections(base, second)
  const reExtracted = await reExtractAfterSourceChange(base, progress)
  const frozenVersion = await freezeAndReextractWardrobe(base, reExtracted)
  await backToFirstWardrobeSource(base, reExtracted, frozenVersion)
}
