import assert from 'node:assert/strict'
import { adminSqlExecute, adminSqlSelect } from '@optisensus/database'
import {
  applyLibrary,
  assertJmError,
  createTask,
  getTask,
  grantOf,
  issueTaskGrant,
  listTasks,
  taskOf,
  tasksOf,
} from './jm-http-flow.mts'
import { deleteTask, listTaskTrash, restoreTask, taskTrashOf, trashEntryOf } from './jm-016-recycle-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  assertTrace,
  countRows,
  recycleTaskBody,
  type RecycleBase,
} from './jm-016-recycle-scenario-support.mts'

async function setupFailureFixture(base: RecycleBase) {
  const { ctx } = base
  const group = await createSyntheticGroup(ctx, 'jm-recycle-failrestore', 'jm')
  const project = await createNamedProject(ctx, group, '恢复失败项目')
  const library = await createReadyLibrary(ctx, group, { name: '恢复失败素材', seed: 71 })
  const task = taskOf(await createTask(ctx, group, project.id, recycleTaskBody('恢复失败任务')), 201)
  const applied = taskOf(await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id }), 200)
  const voiceGrantBefore = grantOf(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: task.id, role: 'voice' }),
  )
  const deleted = trashEntryOf(
    await deleteTask(ctx, group, project.id, task.id, {
      confirmed: true,
      expectedVersion: applied.version,
    }),
  )
  return { group, project, library, task, applied, voiceGrantBefore, deleted }
}

type FailureFixture = Awaited<ReturnType<typeof setupFailureFixture>>

async function installRestoreFailureTrigger(adminUrl: string): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `CREATE OR REPLACE FUNCTION "business"."optisensus_test_fail_restore"() RETURNS trigger
     LANGUAGE plpgsql AS $$
     BEGIN
       IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL AND NEW.name = '恢复失败任务' THEN
         RAISE EXCEPTION 'synthetic restore failure';
       END IF;
       RETURN NEW;
     END
     $$`,
  )
  await adminSqlExecute(
    adminUrl,
    `CREATE TRIGGER "optisensus_test_fail_restore_trigger"
     BEFORE UPDATE ` +
      `ON "business"."jm_tasks"
     FOR EACH ROW EXECUTE FUNCTION "business"."optisensus_test_fail_restore"()`,
  )
}

async function dropRestoreFailureTrigger(adminUrl: string): Promise<void> {
  await adminSqlExecute(
    adminUrl,
    `DROP TRIGGER IF EXISTS "optisensus_test_fail_restore_trigger" ON "business"."jm_tasks"`,
  )
  await adminSqlExecute(adminUrl, `DROP FUNCTION IF EXISTS "business"."optisensus_test_fail_restore"()`)
}

async function assertFailedRestoreRolledBack(base: RecycleBase, fixture: FailureFixture): Promise<void> {
  const { ctx, platform, adminUrl } = base
  const { group, project, task, voiceGrantBefore, deleted } = fixture
  assertJmError(
    await restoreTask(ctx, group, project.id, task.id, { expectedVersion: deleted.version }),
    group,
    503,
    'JM_TASK_RESTORE_FAILED',
  )
  const afterFailure = taskTrashOf(await listTaskTrash(ctx, group, project.id))
  assert.equal(afterFailure.length, 1)
  assert.equal(afterFailure[0]!.id, task.id)
  assert.equal(afterFailure[0]!.deletedAt, deleted.deletedAt)
  assert.equal(afterFailure[0]!.version, deleted.version)
  assertTrace(afterFailure[0]!, ['deleted'])
  assertJmError(await getTask(ctx, group, project.id, task.id), group, 404, 'JM_TASK_NOT_FOUND')
  const row = await adminSqlSelect<{ version: number; deleted_at: string | null }>(
    adminUrl,
    `SELECT version, deleted_at::text AS deleted_at FROM "business"."jm_tasks" WHERE id = $1`,
    [task.id],
  )
  assert.equal(Number(row[0]?.version), deleted.version)
  assert.ok(row[0]?.deleted_at !== null)
  assert.equal(await countRows(adminUrl, 'jm_task_media', task.id), 2)
  assert.equal(platform.isHeld(voiceGrantBefore.versionId, `jm-task:${task.id}:voice`), true)
}

async function assertRetryAfterFailure(base: RecycleBase, fixture: FailureFixture): Promise<void> {
  const { ctx, platform } = base
  const { group, project, library, task, deleted } = fixture
  const restored = taskOf(
    await restoreTask(ctx, group, project.id, task.id, { expectedVersion: deleted.version }),
    200,
  )
  assert.equal(restored.version, deleted.version + 1)
  assert.equal(restored.name, '恢复失败任务')
  assert.equal(restored.libraryId, library.id)
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project.id)).map((entry) => entry.id),
    [task.id],
  )
  assert.deepEqual(taskTrashOf(await listTaskTrash(ctx, group, project.id)), [])
  const grant = grantOf(
    await issueTaskGrant(ctx, group, { project: project.id, taskId: task.id, role: 'voice' }),
  )
  assert.equal(platform.isHeld(grant.versionId, `jm-task:${task.id}:voice`), true)
  const deletedAgain = trashEntryOf(await deleteTask(ctx, group, project.id, task.id, { confirmed: true }))
  assertTrace(deletedAgain, ['deleted', 'restored', 'deleted'])
}

export async function verifyFailureRestoreScenario(base: RecycleBase): Promise<void> {
  const fixture = await setupFailureFixture(base)
  await installRestoreFailureTrigger(base.adminUrl)
  try {
    await assertFailedRestoreRolledBack(base, fixture)
  } finally {
    await dropRestoreFailureTrigger(base.adminUrl)
  }
  await assertRetryAfterFailure(base, fixture)
}
