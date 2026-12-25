import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { FIRST_TWO_SEGMENTS, narrationBase, submitCurrent } from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  currentTask,
  GENERATION_ASYNC_PROFILE,
  generationOf,
  generationResponseOf,
  getGeneration,
  seedGeneratedArtifact,
  segmentBaseOf,
  stopGeneration,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import { assertJmError, fetchGrant } from './jm-http-flow.mts'
import { issueSegmentGrant, readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { jmGeneratedBytes } from './mp-005-simulator-generation.mts'
import { rebaseContext } from './jm-011-recovery-fixtures.mts'

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

type CompletedSegment = {
  base: GenerationBase
  seg1: GenerationAttemptView
  expectedBytes: Buffer
}

async function prepareDownloadedSegment(env: ApiHttpTestEnvironment): Promise<CompletedSegment> {
  const base = await narrationBase(env, 'stop-download', {
    segments: FIRST_TWO_SEGMENTS,
  })
  const seg1 = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-stop-download-one'))
  assert.equal(seg1.status, 'succeeded')
  seedGeneratedArtifact(base, seg1)
  assert.ok(seg1.artifact)
  const expectedBytes = jmGeneratedBytes(seg1.artifact.platformVersionId)
  assert.equal(sha256Hex(expectedBytes), seg1.artifact.digest)
  const transfer = await issueSegmentGrant(segmentBaseOf(base), 0, { purpose: 'transfer' })
  assert.equal(transfer.purpose, 'transfer')
  assert.equal(transfer.versionId, seg1.artifact.platformVersionId)
  const downloaded = await fetchGrant(transfer)
  assert.equal(downloaded.status, 200)
  assert.equal(downloaded.headers.get('content-type'), 'video/mp4')
  assert.equal(sha256Hex(downloaded.bytes), seg1.artifact.digest)
  assert.deepEqual(downloaded.bytes, expectedBytes)
  return { base, seg1, expectedBytes }
}

async function stopAndRestartPreservingStop(
  env: ApiHttpTestEnvironment,
  base: GenerationBase,
): Promise<{ taskVersionAfterStop: number }> {
  const stopped = generationResponseOf(await stopGeneration(base, { reason: '完成段后停止' }))
  assert.equal(stopped.generation.stopped, true)
  const taskVersionAfterStop = stopped.generation.taskVersion
  const attemptsAfterStop = stopped.generation.attempts.length
  const operationOffset = base.models.operations.length
  await env.restart()
  rebaseContext(base, env)
  const generationAfter = generationOf(await getGeneration(base))
  assert.equal(generationAfter.stopped, true)
  assert.equal(generationAfter.stopReason, '完成段后停止')
  assert.equal(generationAfter.activeAttemptId, null)
  assert.equal(generationAfter.taskVersion, taskVersionAfterStop)
  assert.equal(generationAfter.attempts.length, attemptsAfterStop)
  assert.equal(
    base.models.operations.slice(operationOffset).filter((operation) => operation.kind === 'submit').length,
    0,
  )
  return { taskVersionAfterStop }
}

async function assertStoppedDownloadAndBlockNext(
  base: GenerationBase,
  seg1: GenerationAttemptView,
  taskVersionAfterStop: number,
): Promise<void> {
  const stillActive = await readSegmentState(segmentBaseOf(base))
  assert.equal(stillActive.segments[0]!.activeVersionId, seg1.versionId)
  const keptVersion = stillActive.segments[0]!.versions.find(
    (version) => version.versionId === seg1.versionId,
  )
  assert.ok(keptVersion, '重启后完成段版本应保留')
  assert.equal(keptVersion.sha256, seg1.artifact!.digest)
  const previewGrant = await issueSegmentGrant(segmentBaseOf(base), 0, { purpose: 'preview' })
  const stillDownloadable = await fetchGrant(previewGrant)
  assert.equal(stillDownloadable.status, 200)
  assert.equal(sha256Hex(stillDownloadable.bytes), seg1.artifact!.digest)
  const taskVersion = (await currentTask(base)).version
  assert.equal(taskVersion, taskVersionAfterStop)
  assertJmError(
    await submitCurrent(base, 2, 'jmg-after-restart-stop-next'),
    base.group,
    409,
    'JM_GENERATION_STOPPED',
  )
  assert.equal(submitOperations(base), 1)
}

async function assertAsyncStopRestart(env: ApiHttpTestEnvironment): Promise<void> {
  const asyncBase = await narrationBase(env, 'stop-async-restart', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(asyncBase, 1, 'jmg-stop-async-one'))
  assert.equal(pending.status, 'pending')
  const asyncStop = generationResponseOf(await stopGeneration(asyncBase, { reason: '异步停止' }))
  assert.equal(asyncStop.attempt?.status, 'cancelled')
  await env.restart()
  rebaseContext(asyncBase, env)
  const asyncAfter = generationOf(await getGeneration(asyncBase))
  assert.equal(asyncAfter.stopped, true)
  assert.equal(asyncAfter.stopReason, '异步停止')
  assert.equal(asyncAfter.activeAttemptId, null)
  assert.equal(asyncAfter.attempts[0]!.status, 'cancelled')
  assertJmError(
    await submitCurrent(asyncBase, 2, 'jmg-after-async-stop-two'),
    asyncBase.group,
    409,
    'JM_GENERATION_STOPPED',
  )
  assert.equal(submitOperations(asyncBase), 1)
}

export async function assertStopDownloadPersistence(env: ApiHttpTestEnvironment): Promise<void> {
  const prepared = await prepareDownloadedSegment(env)
  const stopped = await stopAndRestartPreservingStop(env, prepared.base)
  await assertStoppedDownloadAndBlockNext(prepared.base, prepared.seg1, stopped.taskVersionAfterStop)
  await assertAsyncStopRestart(env)
}
