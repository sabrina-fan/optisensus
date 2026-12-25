import assert from 'node:assert/strict'
import { assertJmError, createTask, listTasks, taskOf, tasksOf } from './jm-http-flow.mts'
import { deleteTask } from './jm-016-recycle-flow.mts'
import type { CoreFixture } from './jm-016-recycle-core-a.mts'
import { recycleTaskBody, type RecycleBase } from './jm-016-recycle-scenario-support.mts'

export async function assertBusyDeleteRejected(base: RecycleBase, fixture: CoreFixture): Promise<void> {
  const { ctx } = base
  const { group, project, task1, task2 } = fixture
  const busy = taskOf(
    await createTask(
      ctx,
      group,
      project.id,
      recycleTaskBody('忙碌任务', {
        segments: [{ index: 0, text: '已提交', status: 'submitted', file: null }],
      }),
    ),
    201,
  )
  assertJmError(
    await deleteTask(ctx, group, project.id, busy.id, { confirmed: true }),
    group,
    409,
    'JM_TASK_DELETE_BUSY',
  )
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project.id))
      .map((entry) => entry.id)
      .sort(),
    [task1.id, task2.id, busy.id].sort(),
  )
}
