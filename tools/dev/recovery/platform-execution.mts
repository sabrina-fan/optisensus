import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'
import {
  asRecord,
  errorCodeOf,
  platformRequest,
  type PlatformCaller,
  type PlatformResponse,
} from './platform-http.mts'

export type ExecutionAttempt = {
  readonly attemptId: string
  readonly executionId: string
  readonly attemptNumber: number
  readonly status: string
  readonly leaseOwner: string
  readonly leaseExpiresAt: string
  readonly fencingToken: number
  readonly progress: number
}

function parseAttempt(value: unknown, label: string): ExecutionAttempt {
  const record = asRecord(value, label)
  const attemptId = record.attemptId
  const executionId = record.executionId
  const attemptNumber = record.attemptNumber
  const fencingToken = record.fencingToken
  if (
    typeof attemptId !== 'string' ||
    typeof executionId !== 'string' ||
    typeof attemptNumber !== 'number' ||
    typeof fencingToken !== 'number'
  ) {
    throw new IntegrationError('PLATFORM_RESPONSE_INVALID', `${label}缺少尝试字段`)
  }
  return {
    attemptId,
    executionId,
    attemptNumber,
    status: String(record.status),
    leaseOwner: String(record.leaseOwner),
    leaseExpiresAt: String(record.leaseExpiresAt),
    fencingToken,
    progress: typeof record.progress === 'number' ? record.progress : 0,
  }
}

export async function claimExecution(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly leaseOwner: string
  readonly leaseTtlMs?: number
}): Promise<{ status: number; attempt?: ExecutionAttempt; response: PlatformResponse }> {
  const response = await platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}/claim`, {
    method: 'POST',
    token: input.token,
    body: {
      leaseOwner: input.leaseOwner,
      ...(input.leaseTtlMs === undefined ? {} : { leaseTtlMs: input.leaseTtlMs }),
    },
  })
  if (response.status !== 200) return { status: response.status, response }
  return {
    status: response.status,
    attempt: parseAttempt(response.json, '执行认领响应'),
    response,
  }
}

export async function renewExecutionLease(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly attemptId: string
  readonly fencingToken: number
  readonly leaseTtlMs?: number
}): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}/lease-renew`, {
    method: 'POST',
    token: input.token,
    body: {
      attemptId: input.attemptId,
      fencingToken: input.fencingToken,
      ...(input.leaseTtlMs === undefined ? {} : { leaseTtlMs: input.leaseTtlMs }),
    },
  })
}

export async function executionProgress(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly attemptId: string
  readonly fencingToken: number
  readonly progress: number
}): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}/progress`, {
    method: 'POST',
    token: input.token,
    body: {
      attemptId: input.attemptId,
      fencingToken: input.fencingToken,
      progress: input.progress,
    },
  })
}

export async function executionUsageReceipt(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly attemptId: string
  readonly providerRequestId: string
  readonly receiptKey: string
  readonly meters: readonly {
    readonly unit: string
    readonly source: 'measured'
    readonly quantity: number
  }[]
}): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}/usage-receipts`, {
    method: 'POST',
    token: input.token,
    body: {
      attemptId: input.attemptId,
      provider: 'synthetic-provider',
      providerRequestId: input.providerRequestId,
      receiptKey: input.receiptKey,
      sequence: 0,
      outcome: 'succeeded',
      meters: input.meters,
    },
  })
}

export async function executionComplete(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly attemptId: string
  readonly fencingToken: number
  readonly output: JsonRecord
}): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}/complete`, {
    method: 'POST',
    token: input.token,
    body: {
      attemptId: input.attemptId,
      fencingToken: input.fencingToken,
      output: input.output,
    },
  })
}

export async function executionFail(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly attemptId: string
  readonly fencingToken: number
  readonly error: JsonRecord
}): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}/fail`, {
    method: 'POST',
    token: input.token,
    body: {
      attemptId: input.attemptId,
      fencingToken: input.fencingToken,
      error: input.error,
    },
  })
}

export async function executionEvents(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
}): Promise<{ readonly events: readonly JsonRecord[]; readonly response: PlatformResponse }> {
  const response = await platformRequest(
    `${input.baseUrl}/v2/executions/${input.executionId}/events?after=0`,
    { token: input.token },
  )
  if (response.status !== 200 || !isRecord(response.json) || !Array.isArray(response.json.events)) {
    throw new IntegrationError(
      'PLATFORM_EVENTS_FAILED',
      `读取执行事件失败（${response.status} ${errorCodeOf(response) ?? 'UNKNOWN'}）`,
    )
  }
  return {
    events: response.json.events.filter(isRecord),
    response,
  }
}

export async function executionGet(input: {
  readonly baseUrl: string
  readonly token: string
  readonly executionId: string
  readonly tenantId: string
  readonly caller: PlatformCaller
  readonly traceId: string
}): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v2/executions/${input.executionId}`, {
    token: input.token,
    headers: {
      'X-Tenant-Id': input.tenantId,
      'X-Namespace': input.caller.ownerNamespace,
      'X-Actor-Id': input.caller.actorId,
      'X-Trace-Id': input.traceId,
    },
  })
}

export async function executionLookup(
  baseUrl: string,
  token: string,
  version: 'v1' | 'v2' | 'v3',
  body: JsonRecord,
): Promise<PlatformResponse> {
  return platformRequest(`${baseUrl}/${version}/executions/lookup`, {
    method: 'POST',
    token,
    body,
  })
}

export function executionIdOf(response: PlatformResponse): string | undefined {
  if (!isRecord(response.json)) return undefined
  const value = response.json.executionId
  return typeof value === 'string' ? value : undefined
}

export function usageIdOf(response: PlatformResponse): string | undefined {
  if (!isRecord(response.json)) return undefined
  const value = response.json.usageId
  return typeof value === 'string' ? value : undefined
}

export async function reapExecutions(
  baseUrl: string,
  token: string,
): Promise<{ status: number; reaped: readonly JsonRecord[]; response: PlatformResponse }> {
  const response = await platformRequest(`${baseUrl}/v2/executions/reap`, {
    method: 'POST',
    token,
    body: {},
  })
  const reaped =
    response.status === 200 && isRecord(response.json) && Array.isArray(response.json.reaped)
      ? response.json.reaped.filter(isRecord)
      : []
  return { status: response.status, reaped, response }
}
