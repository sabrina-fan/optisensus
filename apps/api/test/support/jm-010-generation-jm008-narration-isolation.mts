import assert from 'node:assert/strict'
import { submitCurrent } from './jm-010-generation-api-checks.mts'
import { assertJmError, jmSend, jmTaskPath } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { PERSON_CROP } from './jm-008-reference-http-assert.mts'
import { syntheticVideo } from './jm-008-reference-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  currentTask,
  generationOf,
  getGeneration,
  readBudget,
  segmentBaseOf,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import {
  readJmReferences,
  removeJmReference,
  sendJmReferenceUpload,
  sendReconfirmJmReferences,
} from './jm-010-generation-jm008-helpers.mts'

type BlockedSnapshot = {
  version: number
  budget: unknown
  submits: number
  attempts: number
}

async function snapshotForBlocked(base: GenerationBase): Promise<BlockedSnapshot> {
  const generation = generationOf(await getGeneration(base))
  return {
    version: (await currentTask(base)).version,
    budget: await readBudget(base),
    submits: submitOperations(base),
    attempts: generation.attempts.length,
  }
}

export async function assertStaleSubmitBlocked(
  base: GenerationBase,
  key: string,
  pattern: RegExp,
): Promise<void> {
  const before = await snapshotForBlocked(base)
  const response = await submitCurrent(base, 2, key)
  assertJmError(response, base.group, 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.match(errorMessage(response), pattern)
  assert.deepEqual(await snapshotForBlocked(base), before)
}

export async function assertFrozenReferenceProtection(base: GenerationBase): Promise<void> {
  const taskBefore = await currentTask(base)
  const refsBefore = await readJmReferences(base)
  const budgetBefore = await readBudget(base)
  const generationBefore = generationOf(await getGeneration(base))
  const segmentStateBefore = await readSegmentState(segmentBaseOf(base))
  const submitsBefore = submitOperations(base)
  const blockedUpload = await sendJmReferenceUpload(base, 'person', {
    fileName: '人物C.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'gold' }),
    crop: PERSON_CROP,
    trim: { start: 0.4, duration: 2.2 },
  })
  assertJmError(blockedUpload, base.group, 409, 'JM_TASK_LOCKED')
  assert.match(errorMessage(blockedUpload), /在当前任务重新制作/u)
  const blockedRemove = await removeJmReference(base, 'product')
  assertJmError(blockedRemove, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal((await currentTask(base)).version, taskBefore.version)
  assert.deepEqual((await currentTask(base)).spent, taskBefore.spent)
  assert.deepEqual(await readJmReferences(base), refsBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.deepEqual(generationOf(await getGeneration(base)), generationBefore)
  assert.deepEqual(await readSegmentState(segmentBaseOf(base)), segmentStateBefore)
  assert.equal(submitOperations(base), submitsBefore)
  for (const index of [0, 1]) {
    const versions = segmentStateBefore.segments[index]!.versions
    assert.equal(versions.length, 1)
    assert.equal(versions[0]!.isActive, true)
  }
}

export async function assertReconfirmIsolation(base: GenerationBase): Promise<void> {
  const task = await currentTask(base)
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM010 参考隔离项目')
  const crossProject = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, otherProject.id)}/${base.task.id}/references/reconfirm`,
    { expectedVersion: task.version },
  )
  assertJmError(crossProject, base.group, 403, 'PROJECT_FORBIDDEN')
  const viewer = await createActiveAccount(
    base.ctx,
    `jm010-ref-viewer-${Date.now()}@example.test`,
    'JM010 只读成员',
  )
  const invite = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invite)
  const viewerBase: GenerationBase = { ...base, group: { ...base.group, account: viewer } }
  const viewerResponse = await sendReconfirmJmReferences(viewerBase, task.version)
  assertJmError(viewerResponse, base.group, 403, 'ROLE_FORBIDDEN')
  assert.equal((await currentTask(base)).version, task.version)
}
