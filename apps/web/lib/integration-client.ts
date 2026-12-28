import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseAssetDetail,
  parseAssetList,
  parseTaskPayloadTask,
  parseUsageSummary,
} from './integration-parsers.ts'
import type {
  AssetPanelData,
  CallResult,
  IntegrationScope,
  TaskSummary,
  UsageSummary,
  VersionView,
} from './integration-types.ts'

type TaskInit = { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal }

const UNAVAILABLE = '业务服务暂不可用，请稍后重试'

function encode(value: string): string {
  return encodeURIComponent(value)
}

function workbenchBase(scope: IntegrationScope): string {
  return `workspaces/${encode(scope.workspaceId)}/workbenches/${encode(scope.workbench)}`
}

function projectBase(scope: IntegrationScope): string {
  return `${workbenchBase(scope)}/projects/${encode(scope.projectId)}`
}

function assetsPath(scope: IntegrationScope): string {
  return `${projectBase(scope)}/assets`
}

function assetDetailPath(scope: IntegrationScope, assetId: string): string {
  return `${assetsPath(scope)}/${encode(assetId)}`
}

function tasksPath(scope: IntegrationScope): string {
  return `${projectBase(scope)}/tasks`
}

function reconcilePath(scope: IntegrationScope, taskId: string): string {
  return `${tasksPath(scope)}/${encode(taskId)}/reconcile`
}

function usageSummaryPath(scope: IntegrationScope, taskId: string): string {
  return `${workbenchBase(scope)}/usage/summary?taskId=${encode(taskId)}`
}

function outcomeOf(response: Response, payload: JsonRecord | undefined): CallResult<JsonRecord> {
  if (response.status === 401) return { kind: 'redirect', to: '/login' }
  if (response.status === 403 && payload?.code === 'PASSWORD_CHANGE_REQUIRED') {
    return { kind: 'redirect', to: '/change-password' }
  }
  if (!payload) return { kind: 'error', message: '业务响应异常，请稍后重试' }
  if (!response.ok) {
    return { kind: 'error', message: safeErrorMessage(payload, `请求失败（${response.status}）`) }
  }
  return { kind: 'data', data: payload }
}

async function requestWorkbench(
  path: string,
  init: TaskInit = { method: 'GET' },
): Promise<CallResult<JsonRecord>> {
  const hasBody = init.body !== undefined
  let response: Response
  try {
    response = await fetch(`/api/workbench/${path}`, {
      method: init.method,
      headers: hasBody
        ? { Accept: 'application/json', 'Content-Type': 'application/json' }
        : { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(init.signal && { signal: init.signal }),
      ...(hasBody ? { body: JSON.stringify(init.body) } : {}),
    })
  } catch {
    return { kind: 'error', message: UNAVAILABLE }
  }
  return outcomeOf(response, await readJsonRecord(response))
}

export async function loadAssetPanel(scope: IntegrationScope): Promise<CallResult<AssetPanelData>> {
  const listed = await requestWorkbench(assetsPath(scope))
  if (listed.kind !== 'data') return listed
  const assets = parseAssetList(listed.data)
  if (!assets) return { kind: 'error', message: '样片列表响应异常' }
  const first = assets[0]
  if (!first) return { kind: 'data', data: { assets: [], detail: undefined } }
  const detailResult = await requestWorkbench(assetDetailPath(scope, first.id))
  if (detailResult.kind !== 'data') return detailResult
  const detail = parseAssetDetail(detailResult.data)
  if (!detail) return { kind: 'error', message: '样片详情响应异常' }
  return { kind: 'data', data: { assets, detail } }
}

function buildTaskRequest(assetId: string, version: VersionView): JsonRecord {
  return {
    contractVersion: '0.2.0',
    intentKey: `intent-${crypto.randomUUID()}`,
    taskKind: 'node_frame',
    operation: 'media.frame',
    source: {
      assetId,
      versionId: version.versionId,
      sha256: version.sha256,
      byteSize: version.byteSize,
      objectVersion: `obj-${version.versionId}`,
      authorizationExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      width: 1920,
      height: 1080,
    },
    selection: {
      strategy: 'timestamp',
      point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
    },
    output: { format: 'png', sizing: { mode: 'long-edge', maxLongEdge: 1280 } },
    write: { contentType: 'image/png', maxBytes: 65536 },
    retryPolicy: {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 1000,
      retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
    },
  }
}

function taskResult(result: CallResult<JsonRecord>, label: string): CallResult<TaskSummary> {
  if (result.kind !== 'data') return result
  const task = parseTaskPayloadTask(result.data)
  return task ? { kind: 'data', data: task } : { kind: 'error', message: `${label}响应异常` }
}

export async function createTask(
  scope: IntegrationScope,
  assetId: string,
  version: VersionView,
): Promise<CallResult<TaskSummary>> {
  const result = await requestWorkbench(tasksPath(scope), {
    method: 'POST',
    body: buildTaskRequest(assetId, version),
  })
  return taskResult(result, '创建任务')
}

export async function reconcileTask(
  scope: IntegrationScope,
  taskId: string,
): Promise<CallResult<TaskSummary>> {
  const result = await requestWorkbench(reconcilePath(scope, taskId), { method: 'POST' })
  return taskResult(result, '对账')
}

export async function loadUsageSummary(
  scope: IntegrationScope,
  taskId: string,
  signal?: AbortSignal,
): Promise<CallResult<UsageSummary>> {
  const timeout = AbortSignal.timeout(5000)
  const result = await requestWorkbench(usageSummaryPath(scope, taskId), {
    method: 'GET',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (result.kind !== 'data') return result
  const parsed = parseUsageSummary(result.data)
  return parsed ? { kind: 'data', data: parsed } : { kind: 'error', message: '用量账本响应异常' }
}
