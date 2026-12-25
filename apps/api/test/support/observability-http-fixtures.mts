import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { ApiClient } from './identity-http-client.mts'
import type { TaskScenario } from './tasks-http-harness.mts'
export { requestDigestOf as digestOf } from '../../src/observability-digest.ts'

export type ObservabilityRecord = {
  id?: string
  traceId: string
  workspaceId: string
  workbench: string
  projectId: string | null
  category: string
  action: string
  outcome: string
  actorId: string | null
  resourceType: string | null
  resourceId: string | null
  resourceVersion: number | null
  requestDigest: string | null
  resultSummary: Record<string, unknown> | null
  errorCode: string | null
  durationMs: number
  createdAt: string
}

export type OutboundCapture = {
  url: string
  requests: string[]
  close(): Promise<void>
}

const EXPORT_FIELDS = [
  'id',
  'traceId',
  'category',
  'action',
  'outcome',
  'actorId',
  'workspaceId',
  'workbench',
  'projectId',
  'resourceType',
  'resourceId',
  'resourceVersion',
  'requestDigest',
  'resultSummary',
  'errorCode',
  'durationMs',
  'createdAt',
]

const SAFE_SUMMARY_KEYS = new Set([
  'status',
  'progress',
  'executionStatus',
  'executionId',
  'executionKind',
  'workerAttempt',
  'usageId',
  'version',
  'kind',
  'name',
  'contentType',
  'width',
  'height',
  'byteSize',
  'sha256',
  'errorCode',
  'replayed',
  'authorizationState',
  'cancelRequested',
  'approvalStatus',
  'taskKind',
  'operation',
  'latestVersion',
  'templateId',
  'decision',
  'sourceVersion',
  'retired',
  'attempt',
  'count',
  'httpStatus',
  'method',
  'route',
  'batchId',
  'recordId',
  'caseCount',
  'recordCount',
  'completedCount',
  'failedCount',
  'exportedCount',
  'pendingCount',
  'skipped',
  'exportApproved',
  'recordStatus',
  'exportStatus',
  'exportAttempts',
  'verdict',
  'score',
  'reviewRevision',
  'toolCallCount',
  'invocationId',
  'profileKey',
  'modelId',
])

export function observabilityPath(sc: TaskScenario, suffix: string): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/observability/${suffix}`
}

export function tasksPath(sc: TaskScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks`
}

export function templatesPath(sc: TaskScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/templates`
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function waitForTrace(
  client: ApiClient,
  sc: TaskScenario,
  traceId: string,
  predicate: (records: ObservabilityRecord[]) => boolean,
): Promise<ObservabilityRecord[]> {
  const deadline = Date.now() + 10_000
  let last: ObservableRecords | undefined
  while (Date.now() < deadline) {
    const response = await client.request(observabilityPath(sc, `traces/${traceId}`), {
      cookie: sc.group.account.cookie,
    })
    if (response.status === 200) {
      const body = response.body as { records: ObservabilityRecord[] }
      last = body.records
      if (predicate(body.records)) return body.records
    } else if (response.status !== 404) {
      throw new Error(`追踪查询失败: ${response.status} ${response.text}`)
    }
    await delay(120)
  }
  throw new Error(`等待追踪记录超时 ${traceId}: ${JSON.stringify(last)}`)
}

type ObservableRecords = ObservabilityRecord[]

export async function waitForMetrics(
  client: ApiClient,
  sc: TaskScenario,
  query: string,
  predicate: (body: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + 10_000
  let last: unknown
  while (Date.now() < deadline) {
    const response = await client.request(observabilityPath(sc, `metrics?${query}`), {
      cookie: sc.group.account.cookie,
    })
    if (response.status === 200) {
      const body = response.body as Record<string, unknown>
      last = body
      if (predicate(body)) return body
    } else {
      throw new Error(`指标查询失败: ${response.status} ${response.text}`)
    }
    await delay(120)
  }
  throw new Error(`等待指标超时: ${JSON.stringify(last)}`)
}

export async function startOutboundCapture(): Promise<OutboundCapture> {
  const requests: string[] = []
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? 'GET'} ${request.url ?? '/'}`)
    request.resume()
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end('{}')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

export function assertAuditExport(body: unknown, secrets: readonly string[]): ObservabilityRecord[] {
  const payload = body as { status?: string; records?: Record<string, unknown>[] }
  assert.equal(payload.status, 'ok')
  assert.ok(Array.isArray(payload.records) && payload.records.length > 0)
  for (const record of payload.records) {
    assert.deepEqual(Object.keys(record).sort(), [...EXPORT_FIELDS].sort())
    const summary = record.resultSummary
    if (summary !== null) {
      assert.equal(typeof summary, 'object')
      for (const key of Object.keys(summary as Record<string, unknown>)) {
        assert.ok(SAFE_SUMMARY_KEYS.has(key), `导出摘要字段不得含敏感项 ${key}`)
      }
    }
  }
  const text = JSON.stringify(body)
  for (const secret of secrets) {
    assert.ok(!text.includes(secret), `导出审计不得包含敏感值 ${secret}`)
  }
  for (const forbidden of [
    '"ownerNamespace"',
    '"owner_namespace"',
    '"snapshot"',
    '"cookie"',
    '"authorization"',
    '"password"',
    '"privateKey"',
    '"readGrants"',
    '"writeGrant"',
    '"url"',
    '"signature"',
    '"secret"',
    '"headers"',
    '"body"',
  ]) {
    assert.ok(!text.includes(forbidden), `导出审计不得包含敏感字段 ${forbidden}`)
  }
  return payload.records as unknown as ObservabilityRecord[]
}
