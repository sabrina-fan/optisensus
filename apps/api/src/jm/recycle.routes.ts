import type { AccessResult } from '../access-policy.js'
import type { JmAccess, JmProjectRoute } from '../jm-access.js'
import { parseDeleteTaskBody, parseJm, parsePurgeTaskBody, parseRestoreTaskBody } from './policy.js'
import {
  deleteTask as deleteTaskOp,
  listTaskTrash as listTaskTrashOp,
  purgeTask as purgeTaskOp,
  restoreTask as restoreTaskOp,
} from './recycle.ops.js'

export function listTaskTrashRoute(access: JmAccess, route: JmProjectRoute): Promise<AccessResult> {
  return access.withProjectScope(route, 'list_jm_task_trash', false, async (context, deps) => {
    const tasks = await listTaskTrashOp(deps, context)
    return { status: 200, body: { status: 'ok', tasks } }
  })
}

export function deleteTaskRoute(
  access: JmAccess,
  route: JmProjectRoute,
  taskId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'delete_jm_task'
  return access.withProjectScope(route, action, true, async (context, deps) => {
    const input = parseJm(parseDeleteTaskBody(body))
    const entry = await deleteTaskOp(deps, context, taskId, input)
    access.audit(action, context, { taskId: entry.id, version: entry.version, deletedAt: entry.deletedAt })
    return { status: 200, body: { status: 'ok', task: entry } }
  })
}

export function restoreTaskRoute(
  access: JmAccess,
  route: JmProjectRoute,
  taskId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'restore_jm_task'
  return access.withProjectScope(route, action, true, async (context, deps) => {
    const input = parseJm(parseRestoreTaskBody(body))
    const restored = await restoreTaskOp(deps, context, taskId, input)
    access.audit(action, context, { taskId, version: restored.version })
    return { status: 200, body: { status: 'ok', task: restored.view } }
  })
}

export function purgeTaskRoute(
  access: JmAccess,
  route: JmProjectRoute,
  taskId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'purge_jm_task'
  return access.withProjectScope(route, action, true, async (context, deps) => {
    const input = parseJm(parsePurgeTaskBody(body))
    const purge = await purgeTaskOp(deps, context, taskId, input)
    access.audit(action, context, {
      taskId: purge.taskId,
      alreadyPurged: purge.alreadyPurged,
      releasedHolds: purge.releasedHolds,
    })
    return { status: 200, body: { status: 'ok', purge } }
  })
}
