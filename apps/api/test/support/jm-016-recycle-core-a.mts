import assert from 'node:assert/strict'
import { sha256Hex } from './assets-http-flow.mts'
import {
  applyLibrary,
  assertJmError,
  createTask,
  fetchGrant,
  generateTask,
  getTask,
  grantOf,
  issueLibraryGrant,
  issueTaskGrant,
  listTasks,
  personBytes,
  taskOf,
  tasksOf,
  updateTask,
  voiceBytes,
} from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { deleteTask, listTaskTrash, restoreTask, taskTrashOf, trashEntryOf } from './jm-016-recycle-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  assertTrace,
  countRows,
  recycleTaskBody,
  type RecycleBase,
} from './jm-016-recycle-scenario-support.mts'

export async function createCoreFixture(base: RecycleBase) {
  const { ctx } = base
  const group = await createSyntheticGroup(ctx, 'jm-recycle-core', 'jm')
  const project = await createNamedProject(ctx, group, '回收核心项目')
  const person = personBytes(61)
  const voice = voiceBytes(61, 22)
  const library = await createReadyLibrary(ctx, group, { name: '回收素材', seed: 61, person, voice })
  const task1 = taskOf(await createTask(ctx, group, project.id, recycleTaskBody('回收任务甲')), 201)
  const original = taskOf(
    await applyLibrary(ctx, group, project.id, task1.id, { libraryId: library.id }),
    200,
  )
  assert.equal(original.version, 2)
  assert.equal(original.libraryId, library.id)
  assert.equal(original.media.person?.sha256, sha256Hex(person))
  assert.equal(original.media.voice?.sha256, sha256Hex(voice))
  const task2 = taskOf(await createTask(ctx, group, project.id, recycleTaskBody('回收任务乙')), 201)
  await applyLibrary(ctx, group, project.id, task2.id, { libraryId: library.id })
  const sharedPerson = grantOf(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: task1.id, role: 'person' }),
  )
  const sharedVoice = grantOf(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: task1.id, role: 'voice' }),
  )
  const fixture = {
    group,
    project,
    library,
    task1,
    task2,
    original,
    voice,
    sharedPerson,
    sharedVoice,
    taskHolderPerson: `jm-task:${task1.id}:person`,
    taskHolderVoice: `jm-task:${task1.id}:voice`,
    libraryHolderVoice: `jm-library:${library.id}:voice`,
    task2HolderVoice: `jm-task:${task2.id}:voice`,
  }
  await assertCoreGrants(base, fixture)
  return fixture
}

export type CoreFixture = Awaited<ReturnType<typeof createCoreFixture>>

async function assertCoreGrants(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx, platform } = base
  const { group, project, library, task1, task2, sharedPerson, sharedVoice } = fixture
  assert.equal(
    sharedVoice.versionId,
    grantOf(await issueLibraryGrant(ctx, group, library.id, 'voice')).versionId,
  )
  assert.equal(
    sharedVoice.versionId,
    grantOf(await issueTaskGrant(ctx, group, { project: project.id, taskId: task2.id, role: 'voice' }))
      .versionId,
  )
  assert.equal(platform.isHeld(sharedPerson.versionId, fixture.taskHolderPerson), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.taskHolderVoice), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.libraryHolderVoice), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.task2HolderVoice), true)
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project.id))
      .map((entry) => entry.id)
      .sort(),
    [task1.id, task2.id].sort(),
  )
}

export async function assertDeleteValidation(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group, project, task1, original } = fixture
  assertJmError(
    await deleteTask(ctx, group, project.id, task1.id, {}),
    group,
    400,
    'JM_DELETE_CONFIRM_REQUIRED',
  )
  assertJmError(
    await deleteTask(ctx, group, project.id, task1.id, { confirmed: false }),
    group,
    400,
    'JM_DELETE_CONFIRM_REQUIRED',
  )
  assertJmError(
    await deleteTask(ctx, group, project.id, task1.id, { confirmed: true, actorId: 'u' }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await deleteTask(ctx, group, project.id, task1.id, { confirmed: true, expectedVersion: 99 }),
    group,
    409,
    'JM_TASK_CONFLICT',
  )
  assert.equal(taskOf(await getTask(ctx, group, project.id, task1.id), 200).version, 2)
  assert.equal(original.version, 2)
}

export async function deleteAndAssertTrash(base: RecycleBase, fixture: CoreFixture) {
  const { ctx, platform, adminUrl } = base
  const { group, project, library, task1, task2, original, sharedPerson, sharedVoice } = fixture
  const deleted = trashEntryOf(
    await deleteTask(ctx, group, project.id, task1.id, {
      confirmed: true,
      expectedVersion: original.version,
    }),
  )
  assert.equal(deleted.id, task1.id)
  assert.equal(deleted.projectId, project.id)
  assert.equal(deleted.name, '回收任务甲')
  assert.equal(deleted.version, 3)
  assert.equal(deleted.summary.name, '回收任务甲')
  assert.equal(deleted.summary.scriptLength, '回收测试文案'.length)
  assert.equal(deleted.summary.budget, 320)
  assert.equal(deleted.summary.libraryId, library.id)
  assert.deepEqual(deleted.summary.media, { person: true, voice: true })
  assert.ok(Date.parse(deleted.deletedAt) > 0)
  assertTrace(deleted, ['deleted'])
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project.id)).map((entry) => entry.id),
    [task2.id],
  )
  await assertDeletedHidden(base, fixture)
  const trash = taskTrashOf(await listTaskTrash(ctx, group, project.id))
  assert.deepEqual(
    trash.map((entry) => entry.id),
    [task1.id],
  )
  assertTrace(trash[0]!, ['deleted'])
  assert.equal(await countRows(adminUrl, 'jm_tasks', task1.id), 1)
  assert.equal(await countRows(adminUrl, 'jm_task_media', task1.id), 2)
  assert.equal(platform.isHeld(sharedPerson.versionId, fixture.taskHolderPerson), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.taskHolderVoice), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.libraryHolderVoice), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.task2HolderVoice), true)
  const deletedAgain = trashEntryOf(await deleteTask(ctx, group, project.id, task1.id, { confirmed: true }))
  assert.equal(deletedAgain.deletedAt, deleted.deletedAt)
  assert.equal(deletedAgain.version, deleted.version)
  assertTrace(deletedAgain, ['deleted'])
  return deleted
}

async function assertDeletedHidden(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group, project, library, task1 } = fixture
  assertJmError(await getTask(ctx, group, project.id, task1.id), group, 404, 'JM_TASK_NOT_FOUND')
  assertJmError(
    await updateTask(ctx, group, project.id, task1.id, {
      name: '不应更新',
      script: '回收测试文案',
      scene: '回收测试场景',
      speed: 1.25,
      budget: 320,
      expectedVersion: 3,
    }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await applyLibrary(ctx, group, project.id, task1.id, { libraryId: library.id }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await generateTask(ctx, group, project.id, task1.id, { expectedVersion: 3 }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: task1.id, role: 'voice' }),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
}

export async function assertConflictRestoreAndRestore(
  base: RecycleBase,
  fixture: CoreFixture,
  deleted: Awaited<ReturnType<typeof deleteAndAssertTrash>>,
) {
  const { ctx } = base
  const { group, project, task1, task2, original, sharedVoice } = fixture
  assertJmError(
    await restoreTask(ctx, group, project.id, task1.id, { expectedVersion: 99 }),
    group,
    409,
    'JM_TASK_CONFLICT',
  )
  assert.equal(
    taskTrashOf(await listTaskTrash(ctx, group, project.id)).length,
    1,
    '冲突恢复不得改变回收站状态',
  )
  const restored = taskOf(
    await restoreTask(ctx, group, project.id, task1.id, { expectedVersion: deleted.version }),
    200,
  )
  const replay = taskOf(
    await restoreTask(ctx, group, project.id, task1.id, { expectedVersion: deleted.version }),
    200,
  )
  assert.deepEqual(replay, restored)
  assert.equal(restored.id, task1.id)
  assert.equal(restored.version, 4)
  assert.equal(restored.name, original.name)
  assert.equal(restored.script, original.script)
  assert.equal(restored.scene, original.scene)
  assert.equal(restored.speed, original.speed)
  assert.equal(restored.budget, original.budget)
  assert.deepEqual(restored.segments, original.segments)
  assert.equal(restored.libraryId, original.libraryId)
  assert.equal(restored.libraryName, original.libraryName)
  assert.equal(restored.materialRevision, original.materialRevision)
  assert.equal(restored.media.person?.sha256, original.media.person?.sha256)
  assert.equal(restored.media.voice?.sha256, original.media.voice?.sha256)
  assert.equal(restored.createdAt, original.createdAt)
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, project.id)), [])
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project.id))
      .map((entry) => entry.id)
      .sort(),
    [task1.id, task2.id].sort(),
  )
  const restoredVoiceGrant = grantOf(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: task1.id, role: 'voice' }),
  )
  assert.equal(restoredVoiceGrant.versionId, sharedVoice.versionId)
  assert.deepEqual((await fetchGrant(restoredVoiceGrant)).bytes, fixture.voice)
  const { platform } = base
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.taskHolderVoice), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.libraryHolderVoice), true)
  assert.equal(platform.isHeld(sharedVoice.versionId, fixture.task2HolderVoice), true)
  return deleted.version
}

export async function assertRestoreNoopAndCycle(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group, project, task1 } = fixture
  const restoreNoop = taskOf(await restoreTask(ctx, group, project.id, task1.id, {}), 200)
  assert.equal(restoreNoop.version, 4, '重复恢复不得递增版本')
  assert.equal(taskOf(await getTask(ctx, group, project.id, task1.id), 200).version, 4)
  const deletedAfterRestore = trashEntryOf(
    await deleteTask(ctx, group, project.id, task1.id, { confirmed: true }),
  )
  assertTrace(deletedAfterRestore, ['deleted', 'restored', 'deleted'])
  const restoredFinal = taskOf(await restoreTask(ctx, group, project.id, task1.id, {}), 200)
  assert.equal(restoredFinal.version, deletedAfterRestore.version + 1)
  assert.equal(taskOf(await getTask(ctx, group, project.id, task1.id), 200).version, restoredFinal.version)
}
