import { narrationTasksPath, requestNarration } from './narration-client.ts'
import {
  parseTaskDeleteEnvelope,
  parseTaskPurgeEnvelope,
  parseTaskTrashEnvelope,
} from './narration-recycle-parse.ts'
import type { JmPurgeResult, JmTask, JmTaskTrashEntry } from './narration-types.ts'
import { parseTaskEnvelope } from './narration-parse.ts'

export function fetchNarrationTaskTrash(workspaceId: string, projectId: string): Promise<JmTaskTrashEntry[]> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/trash`,
    'GET',
    undefined,
    parseTaskTrashEnvelope,
    '任务回收站响应异常',
  )
}

export function deleteNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmTaskTrashEntry> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/delete`,
    'POST',
    { confirmed: true, expectedVersion },
    parseTaskDeleteEnvelope,
    '删除口播任务响应异常',
  )
}

export function restoreNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmTask> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/restore`,
    'POST',
    { expectedVersion },
    parseTaskEnvelope,
    '恢复口播任务响应异常',
  )
}

export function purgeNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmPurgeResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/purge`,
    'POST',
    { confirmed: true, expectedVersion },
    parseTaskPurgeEnvelope,
    '永久清理口播任务响应异常',
  )
}
