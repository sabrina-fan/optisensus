import { narrationProjectPath, requestNarration } from './narration-client.ts'
import { parseTourCatalogEnvelope } from './narration-tour-catalog-parse.ts'
import {
  parseTourHistoryEnvelope,
  parseTourReadEnvelope,
  parseTourWriteEnvelope,
} from './narration-tour-detail-parse.ts'
import type { TourReadResult, TourWriteResult } from './narration-tour-results.ts'
import type { JmTourHistory, TourCatalog, TourSettings } from './narration-tour-types.ts'

export type SaveTourPlanInput = {
  expectedVersion: number
  tour_settings?: TourSettings
  plan?: readonly Record<string, unknown>[]
}

function tasksPath(workspaceId: string, projectId: string): string {
  return `${narrationProjectPath(workspaceId, projectId)}/tasks`
}

function tourPath(workspaceId: string, projectId: string, taskId: string): string {
  return `${tasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/tour`
}

export function fetchTourCatalog(workspaceId: string, projectId: string): Promise<TourCatalog> {
  return requestNarration(
    `${narrationProjectPath(workspaceId, projectId)}/tour/catalog`,
    'GET',
    undefined,
    parseTourCatalogEnvelope,
    '场景带看目录响应异常',
  )
}

export function fetchTourDetail(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<TourReadResult> {
  return requestNarration(
    `${tourPath(workspaceId, projectId, taskId)}?history=summary`,
    'GET',
    undefined,
    parseTourReadEnvelope,
    '带看路线响应异常',
  )
}

export function fetchTourHistory(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmTourHistory> {
  return requestNarration(
    `${tourPath(workspaceId, projectId, taskId)}/history?history=summary`,
    'GET',
    undefined,
    parseTourHistoryEnvelope,
    '带看历史响应异常',
  )
}

export function saveTourPlan(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: SaveTourPlanInput,
): Promise<TourWriteResult> {
  return requestNarration(
    `${tourPath(workspaceId, projectId, taskId)}?history=summary`,
    'PUT',
    input,
    parseTourWriteEnvelope,
    '保存带看路线响应异常',
  )
}

export function optimizeTourPending(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<TourWriteResult> {
  return requestNarration(
    `${tourPath(workspaceId, projectId, taskId)}/optimize?history=summary`,
    'POST',
    { expectedVersion },
    parseTourWriteEnvelope,
    '优化待生成片段响应异常',
  )
}
