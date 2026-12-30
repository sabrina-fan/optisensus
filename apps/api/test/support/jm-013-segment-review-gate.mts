import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { applyLibrary, createTask, generateTask, getTask, taskOf } from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { seedBaseProfiles, taskCreateBody } from './jm-http-narration-fixtures.mts'
import { seedSpeechProfiles } from './jm-004-http-support.mts'
import {
  LINE,
  MISSING_TAIL,
  assertJmError,
  confirmSegment,
  gateSegment,
  resetReviewScenarios,
  reviewSegment,
  setReviewScenarios,
  setupSegmentBase,
  uploadSegment,
  wavBytes,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import { reviewedOf } from './jm-013-segment-review-core.mts'
import { composeFinal, platformUploadCreates } from './jm-014-composition-fixtures.mts'

async function assertLockedTaskCanReview(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const locked = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-locked', {
    segments: [{ text: LINE }],
    spent: 25,
  })
  await uploadSegment(locked, 0, wavBytes(180, 2.4))
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const lockedReview = reviewedOf(await reviewSegment(locked, 0), 'passed')
  const passed = await confirmSegment(locked, 0, lockedReview.review.versionId)
  assert.equal(passed.ready, true)
  const lockedTask = taskOf(await getTask(locked.ctx, locked.group, locked.project.id, locked.task.id), 200)
  assert.equal(lockedTask.spent, 25)
}

async function createGenerateGateBase(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<{ gateBase: SegmentBase; taskId: string }> {
  const group = await createSyntheticGroup(ctx, 'jm-segment-generate', 'jm')
  const project = await createNamedProject(ctx, group, '生成门禁项目')
  seedBaseProfiles(simulator, group.namespace)
  seedSpeechProfiles(simulator, group.namespace)
  const library = await createReadyLibrary(ctx, group, {
    name: '生成门禁素材库',
    seed: 77,
    voice: wavBytes(180, 2.4),
  })
  const created = taskOf(
    await createTask(
      ctx,
      group,
      project.id,
      taskCreateBody({
        script: LINE,
        segments: [{ text: LINE, duration: 10 }],
      }),
    ),
    201,
  )
  const applied = taskOf(
    await applyLibrary(ctx, group, project.id, created.id, { libraryId: library.id }),
    200,
  )
  const gateBase: SegmentBase = {
    ctx,
    group,
    project,
    task: applied,
    platform,
    simulator,
  }
  return { gateBase, taskId: created.id }
}

async function assertPreflightBeforeFirstVideo(base: SegmentBase) {
  const { ctx, group, project, task, simulator, platform } = base
  const start = simulator.requests.length
  const uploads = platformUploadCreates(platform)
  const expectedVersion = task.version
  const checked = await generateTask(ctx, group, project.id, task.id, { expectedVersion })
  assert.equal(checked.status, 200, checked.text)
  assert.equal((checked.body as { ready: boolean }).ready, true)
  assertJmError(await gateSegment(base), group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  const result = await composeFinal(base, {
    expectedVersion,
    licenseAuthorized: false,
    watermarkMode: 'preserve',
    materialAuthorized: true,
    watermarkErase: false,
  })
  assertJmError(result, group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  assert.equal(platformUploadCreates(platform), uploads)
  const sent = simulator.requests.slice(start).filter((entry) => entry.method === 'POST')
  assert.deepEqual(
    sent.filter((entry) => !entry.path.endsWith('/cost/quote')),
    [],
  )
  assert.deepEqual(taskOf(await getTask(ctx, group, project.id, task.id), 200), task)
}

async function assertGenerateGateBlocksUntilConfirmed(gateBase: SegmentBase, taskId: string): Promise<void> {
  const { ctx, group, project } = gateBase
  await uploadSegment(gateBase, 0, wavBytes(180, 2.4))
  setReviewScenarios(gateBase.simulator, MISSING_TAIL, { durationMs: 2400 })
  const gateReview = reviewedOf(await reviewSegment(gateBase, 0), 'review')
  let current = taskOf(await getTask(ctx, group, project.id, taskId), 200)
  assertJmError(
    await generateTask(ctx, group, project.id, taskId, { expectedVersion: current.version }),
    group,
    409,
    'JM_SEGMENT_REVIEW_REQUIRED',
  )
  assert.equal((await gateSegment(gateBase)).status, 409)
  await confirmSegment(gateBase, 0, gateReview.review.versionId)
  current = taskOf(await getTask(ctx, group, project.id, taskId), 200)
  const generated = await generateTask(ctx, group, project.id, taskId, {
    expectedVersion: current.version,
  })
  assert.equal(generated.status, 200, generated.text)
  assert.equal((generated.body as { ready?: boolean }).ready, true)
}

export async function runLockedAndGenerateGateScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  await assertLockedTaskCanReview(ctx, platform, simulator)
  const { gateBase, taskId } = await createGenerateGateBase(ctx, platform, simulator)
  await assertPreflightBeforeFirstVideo(gateBase)
  await assertGenerateGateBlocksUntilConfirmed(gateBase, taskId)
  resetReviewScenarios(simulator)
}
