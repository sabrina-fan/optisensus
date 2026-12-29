import { readJsonRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import {
  parseAssetDetail,
  parseAssetList,
  parseTaskPayloadTask,
  parseUsageSummary,
} from '../../../lib/integration-parsers.ts'
import type {
  AssetPanelData,
  IntegrationScope,
  TaskSummary,
  UsageSummary,
  VersionView,
} from '../../../lib/integration-types.ts'
import {
  classifyIntegrationResponse,
  classifyTransportFailure,
  integrationFailure,
  isTimeoutError,
  type IntegrationResult,
} from './integration-failure.ts'

// 代理对默认工作台上游在 5s 中止并折叠成 503；客户端提前收口以保留超时语义。
const REQUEST_TIMEOUT_MS = 4_500

export type TaskCreateIntent = {
  readonly intentKey: string
  readonly authorizationExpiresAt: string
}

function encode(value: string): string {
  return encodeURIComponent(value)
}

function workbenchBase(scope: IntegrationScope): string {
  return `workspaces/${encode(scope.workspaceId)}/workbenches/${encode(scope.workbench)}`
}

function projectBase(scope: IntegrationScope): string {
  return `${workbenchBase(scope)}/projects/${encode(scope.projectId)}`
}

async function requestWorkbench(
  path: string,
  init: {
    readonly method: 'GET' | 'POST'
    readonly body?: unknown
    readonly signal?: AbortSignal | undefined
  },
): Promise<IntegrationResult<JsonRecord>> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  const hasBody = init.body !== undefined
  let response: Response
  try {
    response = await fetch(`/api/workbench/${path}`, {
      method: init.method,
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
      ...(hasBody ? { body: JSON.stringify(init.body) } : {}),
    })
  } catch (error) {
    return classifyTransportFailure({
      cancelled: init.signal?.aborted === true,
      timedOut: timeout.aborted || isTimeoutError(error),
    })
  }
  const payload = await readJsonRecord(response)
  if (init.signal?.aborted) return { kind: 'cancelled' }
  if (timeout.aborted) return classifyTransportFailure({ cancelled: false, timedOut: true })
  return classifyIntegrationResponse(response.status, payload)
}

function invalidResponse(message: string): IntegrationResult<never> {
  return { kind: 'error', error: integrationFailure('invalid-response', message) }
}

export async function loadAssetPanel(
  scope: IntegrationScope,
  signal?: AbortSignal,
): Promise<IntegrationResult<AssetPanelData>> {
  const listed = await requestWorkbench(`${projectBase(scope)}/assets`, { method: 'GET', signal })
  if (listed.kind !== 'data') return listed
  const assets = parseAssetList(listed.data)
  if (!assets) return invalidResponse('样片列表响应异常')
  const first = assets[0]
  if (!first) return { kind: 'data', data: { assets: [], detail: undefined } }
  if (signal?.aborted) return { kind: 'cancelled' }
  const detailResult = await requestWorkbench(`${projectBase(scope)}/assets/${encode(first.id)}`, {
    method: 'GET',
    signal,
  })
  if (detailResult.kind !== 'data') return detailResult
  const detail = parseAssetDetail(detailResult.data)
  if (!detail) return invalidResponse('样片详情响应异常')
  return { kind: 'data', data: { assets, detail } }
}

export function newTaskCreateIntent(): TaskCreateIntent {
  return {
    intentKey: `intent-${crypto.randomUUID()}`,
    authorizationExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  }
}

function taskRequestBody(intent: TaskCreateIntent, assetId: string, version: VersionView): JsonRecord {
  return {
    contractVersion: '0.2.0',
    intentKey: intent.intentKey,
    taskKind: 'node_frame',
    operation: 'media.frame',
    source: {
      assetId,
      versionId: version.versionId,
      sha256: version.sha256,
      byteSize: version.byteSize,
      objectVersion: `obj-${version.versionId}`,
      authorizationExpiresAt: intent.authorizationExpiresAt,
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

function taskResult(result: IntegrationResult<JsonRecord>, label: string): IntegrationResult<TaskSummary> {
  if (result.kind !== 'data') return result
  const task = parseTaskPayloadTask(result.data)
  return task ? { kind: 'data', data: task } : invalidResponse(`${label}响应异常`)
}

async function submitTask(options: {
  readonly scope: IntegrationScope
  readonly suffix: string
  readonly label: string
  readonly body?: unknown
  readonly signal?: AbortSignal | undefined
}): Promise<IntegrationResult<TaskSummary>> {
  const { scope, suffix, label, body, signal } = options
  const result = await requestWorkbench(`${projectBase(scope)}/tasks${suffix}`, {
    method: 'POST',
    ...(body === undefined ? {} : { body }),
    signal,
  })
  return taskResult(result, label)
}

export async function createTask(
  scope: IntegrationScope,
  assetId: string,
  version: VersionView,
  intent: TaskCreateIntent,
  signal?: AbortSignal,
): Promise<IntegrationResult<TaskSummary>> {
  return submitTask({
    scope,
    suffix: '',
    label: '创建任务',
    body: taskRequestBody(intent, assetId, version),
    signal,
  })
}

export async function reconcileTask(
  scope: IntegrationScope,
  taskId: string,
  signal?: AbortSignal,
): Promise<IntegrationResult<TaskSummary>> {
  return submitTask({
    scope,
    suffix: `/${encode(taskId)}/reconcile`,
    label: '对账',
    signal,
  })
}

export async function loadUsageSummary(
  scope: IntegrationScope,
  taskId: string,
  signal?: AbortSignal,
): Promise<IntegrationResult<UsageSummary>> {
  const result = await requestWorkbench(`${workbenchBase(scope)}/usage/summary?taskId=${encode(taskId)}`, {
    method: 'GET',
    signal,
  })
  if (result.kind !== 'data') return result
  const parsed = parseUsageSummary(result.data)
  return parsed ? { kind: 'data', data: parsed } : invalidResponse('用量账本响应异常')
}
