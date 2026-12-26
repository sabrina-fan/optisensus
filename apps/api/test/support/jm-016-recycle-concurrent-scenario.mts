import assert from 'node:assert/strict'
import {
  applyLibrary,
  assertJmError,
  createTask,
  getTask,
  listTasks,
  taskOf,
  tasksOf,
} from './jm-http-flow.mts'
import {
  deleteTask,
  listTaskTrash,
  purgeTask,
  purgeOf,
  restoreTask,
  taskTrashOf,
  trashEntryOf,
} from './jm-016-recycle-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  assertTrace,
  cleanupRequests,
  countRows,
  recycleTaskBody,
  type RecycleBase,
} from './jm-016-recycle-scenario-support.mts'

async function setupConcurrentFixture(base: RecycleBase) {
  const { ctx } = base
  const group = await createSyntheticGroup(ctx, 'jm-recycle-race', 'jm')
  const project = await createNamedProject(ctx, group, '并发回收项目')
  const library = await createReadyLibrary(ctx, group, { name: '并发素材', seed: 91 })
  const task = taskOf(await createTask(ctx, group, project.id, recycleTaskBody('并发任务')), 201)
  const applied = taskOf(await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id }), 200)
  return { group, project, task, applied }
}

type ConcurrentFixture = Awaited<ReturnType<typeof setupConcurrentFixture>>

async function assertConcurrentDeleteAndRestore(
  base: RecycleBase,
  fixture: ConcurrentFixture,
): Promise<void> {
  const { ctx } = base
  const { group, project, task, applied } = fixture
  const deletedResponses = await Promise.all([
    deleteTask(ctx, group, project.id, task.id, { confirmed: true, expectedVersion: applied.version }),
    deleteTask(ctx, group, project.id, task.id, { confirmed: true, expectedVersion: applied.version }),
  ])
  const deletedEntries = deletedResponses.map((response) => trashEntryOf(response))
  assert.equal(deletedEntries[0]!.deletedAt, deletedEntries[1]!.deletedAt)
  assert.equal(deletedEntries[0]!.version, applied.version + 1)
  assert.equal(deletedEntries[1]!.version, applied.version + 1)
  const trash = taskTrashOf(await listTaskTrash(ctx, group, project.id))
  assert.equal(trash.length, 1)
  assertTrace(trash[0]!, ['deleted'])
  assert.deepEqual(tasksOf(await listTasks(ctx, group, project.id)), [])
  const restoredResponses = await Promise.all([
    restoreTask(ctx, group, project.id, task.id, {}),
    restoreTask(ctx, group, project.id, task.id, {}),
  ])
  const restored = restoredResponses.map((response) => taskOf(response, 200))
  assert.equal(restored[0]!.version, applied.version + 2)
  assert.equal(restored[1]!.version, applied.version + 2)
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, project.id)), [])
  assert.equal(taskOf(await getTask(ctx, group, project.id, task.id), 200).version, applied.version + 2)
}

async function assertConcurrentPurge(base: RecycleBase, fixture: ConcurrentFixture): Promise<void> {
  const { ctx, platform, adminUrl } = base
  const { group, project, task } = fixture
  const deletedAgain = trashEntryOf(await deleteTask(ctx, group, project.id, task.id, { confirmed: true }))
  const beforePurgeCleanup = cleanupRequests(platform)
  const purgeResponses = await Promise.all([
    purgeTask(ctx, group, project.id, task.id, { confirmed: true }),
    purgeTask(ctx, group, project.id, task.id, { confirmed: true }),
  ])
  const purges = purgeResponses.map((response) => purgeOf(response))
  assert.equal(purges.filter((entry) => entry.alreadyPurged === false).length, 1)
  assert.equal(purges.filter((entry) => entry.alreadyPurged === true).length, 1)
  assert.ok(purges.some((entry) => entry.releasedHolds >= 2))
  assert.equal(cleanupRequests(platform), beforePurgeCleanup)
  assert.deepEqual(
    purges.map((entry) => entry.cleanup),
    [null, null],
  )
  assert.equal(await countRows(adminUrl, 'jm_tasks', task.id), 0)
  assert.equal(await countRows(adminUrl, 'jm_task_media', task.id), 0)
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, project.id)), [])
  assertJmError(await restoreTask(ctx, group, project.id, task.id, {}), group, 409, 'JM_TASK_PURGED')
  assert.ok(deletedAgain.deletedAt.length > 0)
}

export async function verifyConcurrentScenario(base: RecycleBase): Promise<void> {
  const fixture = await setupConcurrentFixture(base)
  await assertConcurrentDeleteAndRestore(base, fixture)
  await assertConcurrentPurge(base, fixture)
}
