import assert from 'node:assert/strict'
import { getTask, taskOf, jmTaskPath, listTasks, tasksOf } from './jm-http-flow.mts'
import { listTaskTrash, taskTrashOf } from './jm-016-recycle-flow.mts'
import { restartPayload, roundResponseOf } from './jm-015-round-support.mts'
import { roundsViewOf } from './jm-015-flow.mts'
import type { SharedWorkspace, WorkbenchRecords } from './qa-shared-shared-setup.mts'

function request(ws: SharedWorkspace, id: string, path: string, body?: unknown) {
  return ws.ctx.client.request(jmTaskPath(ws.groups.jm, ws.projects.jm.id) + '/' + id + path, {
    cookie: ws.account.cookie,
    ...(body === undefined ? {} : { method: 'POST', body }),
  })
}

export async function restartNarration(ws: SharedWorkspace, task: WorkbenchRecords['task']) {
  const result = roundResponseOf(
    await request(ws, task.id, '/restart', restartPayload(task, 'rk-shared-1', { name: task.name })),
  )
  assert.equal(result.rounds.length, 1)
  assert.equal(result.task.segments.length, 2)
  return result.task
}

export async function narration(ws: SharedWorkspace, id: string) {
  const task = taskOf(await getTask(ws.ctx, ws.groups.jm, ws.projects.jm, id), 200)
  const history = roundsViewOf(await request(ws, id, '/rounds'))
  const records = await Promise.all(
    history.rounds.map(async (round) => {
      const response = await request(ws, id, '/rounds/' + encodeURIComponent(round.round_key) + '/record')
      assert.equal(response.status, 200, response.text)
      const body = response.body as { record: { task_id: string; segments: unknown[] } }
      assert.equal(body.record.task_id, id)
      assert.ok(body.record.segments.length)
      return body.record
    }),
  )
  return { task, history, records }
}

export async function narrationState(ws: SharedWorkspace) {
  const args = [ws.ctx, ws.groups.jm, ws.projects.jm.id] as const
  const tasks = tasksOf(await listTasks(...args))
  return {
    tasks,
    details: await Promise.all(tasks.map((t) => narration(ws, t.id))),
    trash: taskTrashOf(await listTaskTrash(...args)),
  }
}

export async function editScript(ws: SharedWorkspace, task: WorkbenchRecords['task']) {
  const response = await request(ws, task.id, '/edit-script')
  assert.equal(response.status, 200, response.text)
  const body = response.body as {
    schema_version: string
    export: { task_id: string; task_version: number; history: unknown[]; planned_segments: unknown[] }
  }
  assert.equal(body.schema_version, 'jm.edit-script.export.v1')
  assert.equal(body.export.task_id, task.id)
  assert.equal(body.export.task_version, task.version)
  assert.equal(body.export.history.length, 1)
  assert.equal(body.export.planned_segments.length, task.segments.length)
  return body.export
}
