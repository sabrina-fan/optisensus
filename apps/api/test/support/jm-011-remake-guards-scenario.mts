import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { narrationBase, submitCurrent } from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  currentTask,
  generationResponseOf,
  readBudget,
  replaceGeneration,
  segmentBaseOf,
  stopGeneration,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import { assertJmError, jmSend, jmTaskPath } from './jm-http-flow.mts'
import { assertJmSafe, LINE, readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { uploadClip } from './jm-014-composition-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  previewOf,
  previewRemake,
  remakeGeneration,
  type RemakePreviewView,
} from './jm-011-recovery-fixtures.mts'
import { assertPreviewNoSideEffects, createManualTask } from './jm-011-remake-support.mts'

type GuardContext = {
  base: GenerationBase
  taskBefore: Awaited<ReturnType<typeof currentTask>>
  preview: RemakePreviewView
}

async function prepareBudgetBlockedRemake(
  env: ApiHttpTestEnvironment,
  red4: Buffer,
  blue4: Buffer,
): Promise<GuardContext> {
  const { base, segmentBase } = await createManualTask(env, 'remake-guards', {
    budget: 300,
    segments: [
      { text: LINE, duration: 4 },
      { text: LINE, duration: 4 },
    ],
  })
  await uploadClip(segmentBase, 0, red4, '首段红4秒.mp4')
  await uploadClip(segmentBase, 1, blue4, '第二段蓝4秒.mp4')
  const taskBefore = await currentTask(base)
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, false)
  assert.ok(preview.blockers.some((blocker) => blocker.code === 'JM_TASK_BUDGET_EXCEEDED'))
  assert.equal(preview.cost.additionalEstimatedAmount, 400)
  assert.equal(preview.cost.remainingBefore, 300)
  assert.equal(preview.cost.remainingAfter, -100)
  assert.equal(preview.cost.shortfall, 100)
  assert.equal(preview.cost.accountAvailableBefore, 5_000_000)
  assert.equal(preview.cost.accountAvailableAfter, 4_999_600)
  await assertPreviewNoSideEffects(base, taskBefore.version)
  assertJmError(
    await remakeGeneration(base, {
      segmentIndex: 1,
      expectedVersion: taskBefore.version,
      idempotencyKey: 'jm011-remake-budget',
      previewSignature: preview.previewSignature,
    }),
    base.group,
    409,
    'JM_TASK_BUDGET_EXCEEDED',
  )
  assert.equal((await currentTask(base)).version, taskBefore.version)
  assert.equal((await readBudget(base)).requests.length, 0)
  assert.equal(submitOperations(base), 0)
  return { base, taskBefore, preview }
}

function previewPathFor(base: GenerationBase): string {
  return `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/generation/remake-preview`
}

async function assertPreviewQueryValidation(base: GenerationBase): Promise<void> {
  const previewPath = previewPathFor(base)
  for (const search of ['', '?segmentIndex=0', '?segmentIndex=abc', '?segmentIndex=1&extra=1']) {
    const response = await jmSend(base.ctx, base.group, 'GET', `${previewPath}${search}`)
    assertJmSafe(response, base.group)
    assertJmError(response, base.group, 400, 'INVALID_JM_INPUT')
  }
  assertJmError(
    await jmSend(base.ctx, base.group, 'GET', `${previewPath}?segmentIndex=9`),
    base.group,
    422,
    'JM_SEGMENTS_INVALID',
  )
}

async function assertBadRemakeBodies(base: GenerationBase, preview: RemakePreviewView): Promise<void> {
  for (const bad of [
    { segmentIndex: 1, idempotencyKey: 'jm011-remake-bad-1' },
    {
      segmentIndex: 1,
      idempotencyKey: 'jm011-remake-bad-2',
      previewSignature: 'not-a-signature',
    },
    {
      segmentIndex: 1,
      idempotencyKey: 'jm011-remake-bad-3',
      previewSignature: preview.previewSignature,
      ownerNamespace: 'evil',
    },
  ]) {
    assertJmError(await remakeGeneration(base, bad), base.group, 400, 'INVALID_JM_INPUT')
  }
  assert.equal(submitOperations(base), 0)
}

async function addViewerBase(base: GenerationBase): Promise<GenerationBase> {
  const viewer = await createActiveAccount(
    base.ctx,
    `jm011-remake-viewer-${Date.now()}@example.test`,
    'JM011 重做只读成员',
  )
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitationId)
  return { ...base, group: { ...base.group, account: viewer } }
}

async function assertViewerIsolation(
  base: GenerationBase,
  taskBefore: Awaited<ReturnType<typeof currentTask>>,
): Promise<void> {
  const viewerBase = await addViewerBase(base)
  const viewerPreview = previewOf(await previewRemake(viewerBase, 1))
  assert.equal(viewerPreview.eligible, false)
  assertJmError(
    await remakeGeneration(viewerBase, {
      segmentIndex: 1,
      expectedVersion: taskBefore.version,
      idempotencyKey: 'jm011-remake-viewer',
      previewSignature: viewerPreview.previewSignature,
    }),
    viewerBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
}

async function assertCrossProjectIsolation(
  base: GenerationBase,
  taskBefore: Awaited<ReturnType<typeof currentTask>>,
  preview: RemakePreviewView,
): Promise<void> {
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM011 重做隔离项目')
  const crossProjectBase: GenerationBase = {
    ...base,
    project: otherProject,
    ctx: base.ctx,
  }
  const crossPath = `${jmTaskPath(base.group, otherProject.id)}/${base.task.id}/generation/remake-preview?segmentIndex=1`
  assertJmError(await jmSend(base.ctx, base.group, 'GET', crossPath), base.group, 404, 'JM_TASK_NOT_FOUND')
  assertJmError(
    await remakeGeneration(crossProjectBase, {
      segmentIndex: 1,
      expectedVersion: taskBefore.version,
      idempotencyKey: 'jm011-remake-cross',
      previewSignature: preview.previewSignature,
    }),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assert.equal(submitOperations(base), 0)
}

async function assertStoppedRemakeBlocked(env: ApiHttpTestEnvironment): Promise<void> {
  const stoppedBase = await narrationBase(env, 'remake-stopped', {
    segments: [{ text: LINE, duration: 4 }],
  })
  const generated = generationResponseOf(await submitCurrent(stoppedBase, 1, 'jm011-stop-before-remake'))
  assert.equal(generated.attempt!.status, 'succeeded')
  await stopGeneration(stoppedBase, { reason: '重做前停止' })
  const stoppedPreview = previewOf(await previewRemake(stoppedBase, 1))
  assert.equal(stoppedPreview.eligible, false)
  assert.ok(stoppedPreview.blockers.some((blocker) => blocker.code === 'JM_GENERATION_STOPPED'))
  assert.equal(stoppedPreview.cost.additionalEstimatedAmount, 400)
  assert.equal(submitOperations(stoppedBase), 1)
  assertJmError(
    await remakeGeneration(stoppedBase, {
      segmentIndex: 1,
      expectedVersion: stoppedPreview.taskVersion,
      idempotencyKey: 'jm011-remake-stopped',
      previewSignature: stoppedPreview.previewSignature,
    }),
    stoppedBase.group,
    409,
    'JM_GENERATION_STOPPED',
  )
  assert.equal(submitOperations(stoppedBase), 1)
  const stoppedState = await readSegmentState(segmentBaseOf(stoppedBase))
  assert.equal(stoppedState.segments[0]!.versions.length, 1)
}

async function assertActiveGenerationBlocked(env: ApiHttpTestEnvironment): Promise<void> {
  const activeBase = await narrationBase(env, 'remake-active', {
    profileKey: 'video-async',
    segments: [{ text: LINE, duration: 4 }],
  })
  const pending = attemptOfAttempt(await submitCurrent(activeBase, 1, 'jm011-active-pending'))
  assert.equal(pending.status, 'pending')
  const activePreview = previewOf(await previewRemake(activeBase, 1))
  assert.equal(activePreview.eligible, false)
  assert.ok(activePreview.blockers.some((blocker) => blocker.code === 'JM_GENERATION_IN_PROGRESS'))
  assert.equal(activePreview.cost.additionalEstimatedAmount, 400)
  assert.equal(submitOperations(activeBase), 1)
  assertJmError(
    await replaceGeneration(activeBase, {
      segmentIndex: 1,
      expectedVersion: activePreview.taskVersion,
      idempotencyKey: 'jm011-replace-active',
    }),
    activeBase.group,
    409,
    'JM_GENERATION_IN_PROGRESS',
  )
}

export async function assertRemakeGuards(
  env: ApiHttpTestEnvironment,
  red4: Buffer,
  blue4: Buffer,
): Promise<void> {
  const { base, taskBefore, preview } = await prepareBudgetBlockedRemake(env, red4, blue4)
  await assertPreviewQueryValidation(base)
  await assertBadRemakeBodies(base, preview)
  await assertViewerIsolation(base, taskBefore)
  await assertCrossProjectIsolation(base, taskBefore, preview)
  await assertStoppedRemakeBlocked(env)
  await assertActiveGenerationBlocked(env)
}
