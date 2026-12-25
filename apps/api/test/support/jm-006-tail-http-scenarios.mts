import assert from 'node:assert/strict'
import { assertJmError } from './jm-http-flow.mts'
import {
  assertNoPromptLeak,
  extractTailFrame,
  getPrompts,
  syntheticMp4,
  syntheticPng,
  tailReadGrant,
  uploadFirstSegmentBytes,
  type PromptTestBase,
} from './jm-006-http-fixtures.mts'
import { createTwoSegmentTask, promptsOf } from './jm-006-http-scenarios.mts'

async function assertSmallTailSourceRejected(base: PromptTestBase, taskId: string): Promise<void> {
  // Missing source rejects extraction.
  assertJmError(
    await extractTailFrame(base, taskId, { expectedVersion: 1 }),
    base.group,
    409,
    'JM_FIRST_SEGMENT_REQUIRED',
  )
  // 480×854 source is accepted as metadata but rejected for 720P tail-frame cache.
  const smallUpload = await uploadFirstSegmentBytes(base, taskId, {
    expectedVersion: 1,
    fileName: 'first-480p.mp4',
    bytes: syntheticMp4('small-480'),
    probeWidth: 480,
    probeHeight: 854,
  })
  assert.equal(smallUpload.status, 200, smallUpload.text)
  assertJmError(
    await extractTailFrame(base, taskId, { expectedVersion: 2 }),
    base.group,
    422,
    'JM_TAIL_FRAME_SOURCE_TOO_SMALL',
  )
  assertJmError(await tailReadGrant(base, taskId), base.group, 409, 'JM_TAIL_FRAME_REQUIRED')
}

async function assertWrongTailSizeRejected(base: PromptTestBase, taskId: string): Promise<void> {
  // Wrong size from simulator must be rejected and NOT cached.
  const wrongUpload = await uploadFirstSegmentBytes(base, taskId, {
    expectedVersion: 2,
    fileName: 'first-720p-wrong.mp4',
    bytes: syntheticMp4('source-wrong'),
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(wrongUpload.status, 200, wrongUpload.text)
  const wrongVer = (await getSourceVersionId(base, taskId))!
  const wrongPng = syntheticPng(496, 864, [210, 48, 48])
  base.mediaSimulator.setFrameFixture(wrongVer, {
    bytes: wrongPng,
    width: 496,
    height: 864,
    contentType: 'image/png',
  })
  assertJmError(
    await extractTailFrame(base, taskId, { expectedVersion: 3 }),
    base.group,
    502,
    'JM_TAIL_FRAME_SIZE_MISMATCH',
  )
  assertJmError(await tailReadGrant(base, taskId), base.group, 409, 'JM_TAIL_FRAME_REQUIRED')
}

async function extractAndAssertTailSourceA(base: PromptTestBase, taskId: string): Promise<number> {
  // Replace with 720×1280 source A and extract valid same-size PNG tail frame.
  const uploadA = await uploadFirstSegmentBytes(base, taskId, {
    expectedVersion: 3,
    fileName: 'first-720p-a.mp4',
    bytes: syntheticMp4('source-a'),
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploadA.status, 200, uploadA.text)
  const bodyA = uploadA.body as { task: { version: number }; tail_frame: { source: { sha256: string } } }
  assert.equal(bodyA.task.version, 4)
  const pngA = syntheticPng(720, 1280, [48, 120, 210])
  const sourceVerA = (await getSourceVersionId(base, taskId))!
  base.mediaSimulator.setFrameFixture(sourceVerA, {
    bytes: pngA,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const submitsBefore = base.mediaSimulator.requests.filter((r) => r.path.includes('/executions')).length
  const extractedA = await extractTailFrame(base, taskId, { expectedVersion: 4 })
  assert.equal(extractedA.status, 200, extractedA.text)
  assertNoPromptLeak(extractedA)
  const extBodyA = extractedA.body as {
    cache_hit: boolean
    task: { version: number }
    tail_frame: { cache_ready: boolean; cache: { width: number; height: number } }
  }
  assert.equal(extBodyA.cache_hit, false)
  assert.equal(extBodyA.task.version, 5)
  assert.equal(extBodyA.tail_frame.cache_ready, true)
  assert.equal(extBodyA.tail_frame.cache.width, 720)
  assert.equal(extBodyA.tail_frame.cache.height, 1280)

  // Read grant returns the actual PNG bytes.
  const grantRes = await tailReadGrant(base, taskId)
  assert.equal(grantRes.status, 200, grantRes.text)
  const grantUrl = (grantRes.body as { grant: { url: string } }).grant.url
  const fetchedPng = Buffer.from(await (await fetch(grantUrl)).arrayBuffer())
  assert.deepEqual(fetchedPng, pngA)
  return submitsBefore
}

async function assertTailCacheHit(
  base: PromptTestBase,
  taskId: string,
  submitsBefore: number,
): Promise<void> {
  // Repeated extraction hits cache with zero extra MP-003 submit and no version bump.
  const submitsAfterFirst = base.mediaSimulator.requests.filter((r) => r.path.includes('/executions')).length
  assert.ok(submitsAfterFirst > submitsBefore)
  const cachedHit = await extractTailFrame(base, taskId, { expectedVersion: 5 })
  assert.equal(cachedHit.status, 200, cachedHit.text)
  assert.equal((cachedHit.body as { cache_hit: boolean }).cache_hit, true)
  assert.equal((cachedHit.body as { task: { version: number } }).task.version, 5)
  assert.equal(
    base.mediaSimulator.requests.filter((r) => r.path.includes('/executions')).length,
    submitsAfterFirst,
  )
}

async function replaceTailSourceAndAssertInvalidation(base: PromptTestBase, taskId: string): Promise<void> {
  // Replace first segment with 720×1280 source B -> old tail-frame cache invalidated.
  const uploadB = await uploadFirstSegmentBytes(base, taskId, {
    expectedVersion: 5,
    fileName: 'first-720p-b.mp4',
    bytes: syntheticMp4('source-b'),
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploadB.status, 200, uploadB.text)
  const bodyB = uploadB.body as {
    cache_invalidated: boolean
    task: { version: number }
    tail_frame: { cache_ready: boolean; invalidation_reason: string | null }
  }
  assert.equal(bodyB.cache_invalidated, true)
  assert.equal(bodyB.task.version, 6)
  assert.equal(bodyB.tail_frame.cache_ready, false)
  assert.match(String(bodyB.tail_frame.invalidation_reason), /已失效/u)
  assertJmError(await tailReadGrant(base, taskId), base.group, 409, 'JM_TAIL_FRAME_REQUIRED')
}

async function extractTailSourceB(base: PromptTestBase, taskId: string): Promise<void> {
  // Re-extracting from source B produces a fresh PNG cache.
  const sourceVerB = (await getSourceVersionId(base, taskId))!
  const pngB = syntheticPng(720, 1280, [30, 180, 90])
  base.mediaSimulator.setFrameFixture(sourceVerB, {
    bytes: pngB,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const extractedB = await extractTailFrame(base, taskId, { expectedVersion: 6 })
  assert.equal(extractedB.status, 200, extractedB.text)
  assert.equal((extractedB.body as { cache_hit: boolean }).cache_hit, false)
  assert.equal((extractedB.body as { task: { version: number } }).task.version, 7)
}

export async function tailFrameCacheAndInvalidationScenario(base: PromptTestBase): Promise<void> {
  const task = await createTwoSegmentTask(base)
  await assertSmallTailSourceRejected(base, task.id)
  await assertWrongTailSizeRejected(base, task.id)
  const submitsBefore = await extractAndAssertTailSourceA(base, task.id)
  await assertTailCacheHit(base, task.id, submitsBefore)
  await replaceTailSourceAndAssertInvalidation(base, task.id)
  await extractTailSourceB(base, task.id)
}

async function getSourceVersionId(base: PromptTestBase, taskId: string): Promise<string | undefined> {
  const prompts = promptsOf(await getPrompts(base, taskId))
  const sha = prompts.tail_frame.source?.sha256
  if (!sha) return undefined
  const probes = base.mediaSimulator.requests.filter((r) => r.path.includes('/media/probe'))
  const last = probes.at(-1)?.body as { assetVersionId?: string } | undefined
  return last?.assetVersionId
}
