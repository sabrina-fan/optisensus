import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { adminSqlExecute } from '@optisensus/database'
import {
  applyLibrary,
  assertJmError,
  createTask,
  fetchGrant,
  getTask,
  grantOf,
  issueLibraryGrant,
  issueTaskGrant,
  personBytes,
  taskOf,
  voiceBytes,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  deleteTask,
  listTaskTrash,
  purgeTask,
  purgeOf,
  restoreTask,
  taskTrashOf,
  trashEntryOf,
} from './jm-016-recycle-flow.mts'
import {
  cleanupRequests,
  countRows,
  recycleTaskBody,
  type RecycleBase,
} from './jm-016-recycle-scenario-support.mts'

async function setupPurgeFixture(base: RecycleBase) {
  const { ctx, platform, adminUrl } = base
  const group = await createSyntheticGroup(ctx, 'jm-recycle-purge', 'jm')
  const project = await createNamedProject(ctx, group, '彻底清理项目')
  const person = personBytes(81)
  const voice = voiceBytes(81, 22)
  const library = await createReadyLibrary(ctx, group, {
    name: '清理素材',
    seed: 81,
    person,
    voice,
  })
  const taskA = taskOf(await createTask(ctx, group, project.id, recycleTaskBody('清理任务甲')), 201)
  const appliedA = taskOf(
    await applyLibrary(ctx, group, project.id, taskA.id, { libraryId: library.id }),
    200,
  )
  const taskB = taskOf(await createTask(ctx, group, project.id, recycleTaskBody('清理任务乙')), 201)
  await applyLibrary(ctx, group, project.id, taskB.id, { libraryId: library.id })
  const sharedVoice = grantOf(await issueLibraryGrant(ctx, group, library.id, 'voice'))
  const tempVersionId = platform.seedUnregisteredVersion({
    ownerNamespace: group.namespace,
    bytes: Buffer.from('synthetic-jm-task-temp-preview-bytes'),
    contentType: 'video/mp4',
    fileName: '任务临时预览.mp4',
    retentionClass: 'temp',
  })
  const previewHolder = `jm-task:${taskA.id}:preview`
  platform.seedHold(tempVersionId, previewHolder)
  platform.ageVersion(tempVersionId, 2 * 86_400_000)
  await adminSqlExecute(
    adminUrl,
    `INSERT INTO "business"."jm_hold_outbox"
       ("id", "workspace_id", "owner_namespace", "workbench", "platform_version_id", "holder_id",
        "operation", "status", "attempts", "updated_at")
     VALUES ($1, $2, $3, 'jm', $4, $5, 'release', 'pending', 0, NOW())`,
    [`obx_${randomUUID()}`, group.workspaceId, group.namespace, tempVersionId, previewHolder],
  )
  assert.equal(platform.version(tempVersionId)?.status, 'ready')
  assert.deepEqual(platform.activeHolds(tempVersionId), [previewHolder])
  return { group, project, library, voice, taskA, appliedA, taskB, sharedVoice, tempVersionId, previewHolder }
}

type PurgeFixture = Awaited<ReturnType<typeof setupPurgeFixture>>

async function deleteFirstAndAssertPurgeValidation(base: RecycleBase, fixture: PurgeFixture) {
  const { ctx } = base
  const { group, project, taskA, appliedA } = fixture
  assertJmError(await restoreTask(ctx, group, project.id, taskA.id, {}), group, 409, 'JM_TASK_NOT_DELETED')
  const deletedA = trashEntryOf(
    await deleteTask(ctx, group, project.id, taskA.id, {
      confirmed: true,
      expectedVersion: appliedA.version,
    }),
  )
  assertJmError(
    await purgeTask(ctx, group, project.id, taskA.id, {}),
    group,
    400,
    'JM_DELETE_CONFIRM_REQUIRED',
  )
  assertJmError(
    await purgeTask(ctx, group, project.id, taskA.id, { confirmed: true, ownerNamespace: 'x' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await purgeTask(ctx, group, project.id, taskA.id, { confirmed: true, expectedVersion: 99 }),
    group,
    409,
    'JM_TASK_CONFLICT',
  )
  return deletedA
}

async function runFirstPurge(
  base: RecycleBase,
  fixture: PurgeFixture,
  deletedA: Awaited<ReturnType<typeof deleteFirstAndAssertPurgeValidation>>,
) {
  const { ctx, platform } = base
  const { group, project, taskA, sharedVoice, tempVersionId, previewHolder } = fixture
  const beforeReleaseEvents = platform.holdEvents.filter(
    (event) => event.versionId === sharedVoice.versionId && event.action === 'release',
  ).length
  const purge = purgeOf(
    await purgeTask(ctx, group, project.id, taskA.id, {
      confirmed: true,
      expectedVersion: deletedA.version,
    }),
  )
  assert.equal(purge.taskId, taskA.id)
  assert.equal(purge.alreadyPurged, false)
  assert.ok(purge.releasedHolds >= 3, `应释放任务甲全部引用，实际 ${purge.releasedHolds}`)
  assert.ok(purge.cleanup !== null)
  assert.ok(purge.cleanup!.deletedVersions >= 1)
  assert.ok(Date.parse(purge.purgedAt) > 0)
  const cleanupAfterFirst = cleanupRequests(platform)
  assert.equal(cleanupAfterFirst, 1)
  assert.equal(
    platform.requests
      .filter((entry) => entry.pathname === '/v1/storage/cleanup/run')
      .every((entry) => (entry.scope ?? '').split(/\s+/u).includes('storage.admin')),
    true,
  )
  assert.equal(platform.isHeld(tempVersionId, previewHolder), false)
  const releasesAfterFirst = platform.holdEvents.filter(
    (event) =>
      event.action === 'release' &&
      (event.versionId === sharedVoice.versionId || event.versionId === tempVersionId),
  ).length
  assert.ok(releasesAfterFirst > beforeReleaseEvents)
  return { cleanupAfterFirst, releasesAfterFirst }
}

async function assertFirstPurgeHoldsAndEndpoints(
  base: RecycleBase,
  fixture: PurgeFixture,
  deletedA: Awaited<ReturnType<typeof deleteFirstAndAssertPurgeValidation>>,
): Promise<void> {
  const { ctx, platform, adminUrl } = base
  const { group, project, library, voice, taskA, taskB, sharedVoice, tempVersionId } = fixture
  assert.equal(platform.isHeld(sharedVoice.versionId, `jm-task:${taskA.id}:voice`), false)
  assert.equal(platform.isHeld(sharedVoice.versionId, `jm-library:${library.id}:voice`), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, `jm-task:${taskB.id}:voice`), true)
  assert.equal(platform.version(sharedVoice.versionId)?.status, 'ready')
  assert.notEqual(platform.version(tempVersionId)?.status, 'ready')
  assert.deepEqual(platform.activeHolds(tempVersionId), [])
  const taskBGrant = grantOf(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: taskB.id, role: 'voice' }),
  )
  assert.equal(taskBGrant.versionId, sharedVoice.versionId)
  assert.deepEqual((await fetchGrant(taskBGrant)).bytes, voice)
  assert.deepEqual(
    (await fetchGrant(grantOf(await issueLibraryGrant(ctx, group, library.id, 'voice')))).bytes,
    voice,
  )
  assertJmError(await getTask(ctx, group, project.id, taskA.id), group, 404, 'JM_TASK_NOT_FOUND')
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, project.id)), [])
  assertJmError(await restoreTask(ctx, group, project.id, taskA.id, {}), group, 409, 'JM_TASK_PURGED')
  assertJmError(
    await deleteTask(ctx, group, project.id, taskA.id, { confirmed: true }),
    group,
    409,
    'JM_TASK_PURGED',
  )
  assert.equal(await countRows(adminUrl, 'jm_tasks', taskA.id), 0)
  assert.equal(await countRows(adminUrl, 'jm_task_media', taskA.id), 0)
  assert.ok(deletedA.version >= 1)
}

async function assertPurgeIdempotent(
  base: RecycleBase,
  fixture: PurgeFixture,
  state: Awaited<ReturnType<typeof runFirstPurge>>,
): Promise<void> {
  const { ctx, platform } = base
  const { group, project, taskA, sharedVoice, tempVersionId } = fixture
  const repeated = purgeOf(await purgeTask(ctx, group, project.id, taskA.id, { confirmed: true }))
  assert.equal(repeated.taskId, taskA.id)
  assert.equal(repeated.alreadyPurged, true)
  assert.equal(repeated.releasedHolds, 0)
  assert.equal(repeated.cleanup, null)
  assert.equal(cleanupRequests(platform), state.cleanupAfterFirst)
  assert.equal(
    platform.holdEvents.filter(
      (event) =>
        event.action === 'release' &&
        (event.versionId === sharedVoice.versionId || event.versionId === tempVersionId),
    ).length,
    state.releasesAfterFirst,
  )
}

async function assertSecondPurgePreservesLibrary(base: RecycleBase, fixture: PurgeFixture): Promise<void> {
  const { ctx, platform, adminUrl } = base
  const { group, project, library, voice, taskA, taskB, sharedVoice, tempVersionId, previewHolder } = fixture
  const taskBDeleted = trashEntryOf(await deleteTask(ctx, group, project.id, taskB.id, { confirmed: true }))
  assertJmError(await restoreTask(ctx, group, project.id, taskA.id, {}), group, 409, 'JM_TASK_PURGED')
  const purgeB = purgeOf(
    await purgeTask(ctx, group, project.id, taskB.id, {
      confirmed: true,
      expectedVersion: taskBDeleted.version,
    }),
  )
  assert.equal(purgeB.alreadyPurged, false)
  assert.equal(platform.isHeld(sharedVoice.versionId, `jm-task:${taskB.id}:voice`), false)
  assert.equal(platform.isHeld(sharedVoice.versionId, `jm-library:${library.id}:voice`), true)
  assert.equal(platform.version(sharedVoice.versionId)?.status, 'ready')
  assert.deepEqual(
    (await fetchGrant(grantOf(await issueLibraryGrant(ctx, group, library.id, 'voice')))).bytes,
    voice,
  )
  assert.equal(platform.isHeld(sharedVoice.versionId, `jm-library:${library.id}:voice`), true)
  assert.ok(tempVersionId.length > 0)
  assert.ok(previewHolder.length > 0)
  assert.equal(await countRows(adminUrl, 'jm_tasks', taskB.id), 0)
}

async function assertPurgeFailure(
  base: RecycleBase,
  fixture: PurgeFixture,
  name: string,
  seed: number,
  fault: 'release' | 'cleanup',
): Promise<void> {
  const { ctx, platform, adminUrl } = base
  const { group, project } = fixture
  const library = await createReadyLibrary(ctx, group, { name: `${name}素材`, seed })
  const task = taskOf(await createTask(ctx, group, project.id, recycleTaskBody(name)), 201)
  await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id })
  const deleted = trashEntryOf(await deleteTask(ctx, group, project.id, task.id, { confirmed: true }))
  platform.failNext(fault)
  assertJmError(
    await purgeTask(ctx, group, project.id, task.id, { confirmed: true }),
    group,
    503,
    'JM_TASK_PURGE_FAILED',
  )
  const trashAfterFailure = taskTrashOf(await listTaskTrash(ctx, group, project.id))
  assert.deepEqual(
    trashAfterFailure.map((entry) => entry.id),
    [task.id],
  )
  assert.equal(trashAfterFailure[0]!.deletedAt, deleted.deletedAt)
  assert.equal(await countRows(adminUrl, 'jm_tasks', task.id), 1)
  assert.equal(await countRows(adminUrl, 'jm_task_media', task.id), 2)
  const retried = purgeOf(await purgeTask(ctx, group, project.id, task.id, { confirmed: true }))
  assert.equal(retried.alreadyPurged, false)
  assert.equal(await countRows(adminUrl, 'jm_tasks', task.id), 0)
}

export async function verifyPurgeScenario(base: RecycleBase): Promise<void> {
  const fixture = await setupPurgeFixture(base)
  const deletedA = await deleteFirstAndAssertPurgeValidation(base, fixture)
  const state = await runFirstPurge(base, fixture, deletedA)
  await assertFirstPurgeHoldsAndEndpoints(base, fixture, deletedA)
  await assertPurgeIdempotent(base, fixture, state)
  await assertSecondPurgePreservesLibrary(base, fixture)
  await assertPurgeFailure(base, fixture, '清理失败任务', 82, 'release')
  await assertPurgeFailure(base, fixture, '清理调用失败任务', 83, 'cleanup')
}
