import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { jmSend, jmTaskPath } from './jm-http-flow.mts'
import type { JmPurgeResultView, JmTaskTrashEntryView } from './jm-http-types.mts'

export function jmTaskTrashPath(group: SyntheticGroup, projectId: string): string {
  return `${jmTaskPath(group, projectId)}/trash`
}

export async function listTaskTrash(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'GET', jmTaskTrashPath(group, projectId))
}

export async function deleteTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmTaskPath(group, projectId)}/${taskId}/delete`, body)
}

export async function restoreTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  body: unknown = {},
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmTaskPath(group, projectId)}/${taskId}/restore`, body)
}

export async function purgeTask(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(ctx, group, 'POST', `${jmTaskPath(group, projectId)}/${taskId}/purge`, body)
}

export function taskTrashOf(response: ApiResponse, status = 200): JmTaskTrashEntryView[] {
  assert.equal(response.status, status, `任务回收站响应异常: ${response.text}`)
  const body = response.body as { status?: string; tasks?: JmTaskTrashEntryView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.tasks))
  return body.tasks
}

export function trashEntryOf(response: ApiResponse, status = 200): JmTaskTrashEntryView {
  assert.equal(response.status, status, `任务回收站条目响应异常: ${response.text}`)
  const body = response.body as { status?: string; task?: JmTaskTrashEntryView }
  assert.equal(body.status, 'ok')
  assert.ok(body.task, '响应应包含 task')
  return body.task
}

export function purgeOf(response: ApiResponse, status = 200): JmPurgeResultView {
  assert.equal(response.status, status, `任务清理响应异常: ${response.text}`)
  const body = response.body as { status?: string; purge?: JmPurgeResultView }
  assert.equal(body.status, 'ok')
  assert.ok(body.purge, '响应应包含 purge')
  return body.purge
}
