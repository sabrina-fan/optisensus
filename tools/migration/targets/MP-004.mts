import { jsonObject, runAdapter } from '../adapter.mts'
import { PlatformMediaClient } from '../../../apps/api/src/mp-003-client.ts'
import type { LookupRequestV2 } from '../../../apps/api/src/mp-003-contract.ts'
import type { TaskRuntime } from '../../../apps/api/src/task-service-shared.ts'
import type { TaskRecord } from '../../../apps/api/src/task-records.ts'
const { lookupAndResume } = await import('../../../apps/api/src/task-lookup.ts')

type Input = {
  lookup: LookupRequestV2
  status: number | 'timeout'
  execution?: unknown
  maxAttempts?: number
  expiresAt?: string
  authorization?: string
  cancel?: boolean
  claim?: boolean
}
const now = new Date('2030-01-01T00:00:00Z')
function pendingRequest(input: Input) {
  const expiresAt = input.expiresAt ?? '2030-01-01T00:01:00Z'
  const retryPolicy = {
    maxAttempts: input.maxAttempts ?? 3,
    baseDelayMs: 500,
    maxDelayMs: 2000,
    retryOn: ['TIMEOUT'],
  }
  const source = {
    versionId: 'v7',
    objectVersion: 'obj7',
    sha256: 'a'.repeat(64),
    byteSize: 800,
    authorizationExpiresAt: expiresAt,
  }
  const requestJson = {
    contractVersion: '0.2.0',
    taskKind: 'frame',
    operation: 'media.frame',
    source,
    selection: { strategy: 'tail' },
    output: { format: 'png', sizing: { mode: 'source' } },
    write: { contentType: 'image/png', maxBytes: 500000 },
    requiresApproval: false,
    retryPolicy,
  }
  return { requestJson, expiresAt, source, retryPolicy }
}
function pending(input: Input): TaskRecord {
  const { requestJson, expiresAt, source, retryPolicy } = pendingRequest(input)
  return {
    id: 'task7',
    workspaceId: 'ws7',
    ownerNamespace: 'ns_a',
    projectId: 'p7',
    workbench: 'jm',
    taskKind: 'frame',
    operation: 'media.frame',
    intentKey: input.lookup.idempotencyKey,
    createdByUserId: 'alice',
    traceId: 'trace7',
    requestJson,
    requestDigest: 'b'.repeat(64),
    status: 'dispatching',
    approvalStatus: 'not_required',
    requiresApproval: false,
    cancelRequested: input.cancel ?? false,
    cancelState: null,
    progress: 0,
    submissionUnknown: true,
    executionId: null,
    executionStatus: null,
    usageId: null,
    outputJson: null,
    errorJson: { code: 'SUBMIT_TIMEOUT' },
    retryPolicy,
    localAttempts: 1,
    lastPlatformSeq: 0,
    authorizationState: input.authorization ?? 'active',
    authorizationExpiresAt: new Date(expiresAt),
    sourceAssetId: null,
    sourceVersionId: 'v7',
    sourceSha256: source.sha256,
    sourceByteSize: 800,
    sourceObjectVersion: 'obj7',
    version: 1,
    leaseOwner: null,
    leaseToken: null,
    leaseExpiresAt: null,
    executionReboundAt: null,
    createdAt: now,
    updatedAt: now,
    terminalAt: null,
  }
}

function recordingClient(input: Input, requests: unknown[]) {
  return new PlatformMediaClient({
    baseUrl: 'https://media.invalid',
    authorization: () => 'synthetic',
    timeoutMs: 1000,
    fetch: async (url, init) => {
      if (typeof init?.body !== 'string') throw new TypeError('中台请求体必须为 JSON 文本')
      const body = jsonObject(init.body)
      if (typeof body.idempotencyKey !== 'string') throw new TypeError('查单缺少幂等键')
      requests.push([
        init?.method,
        new URL(url instanceof Request ? url.url : url).pathname,
        body.idempotencyKey,
      ])
      if (input.status === 'timeout') throw new DOMException('deadline', 'TimeoutError')
      return new Response(JSON.stringify(input.execution) ?? null, { status: input.status })
    },
  })
}
await runAdapter(async (input: Input) => {
  const requests: unknown[] = [],
    events: string[] = [],
    releases: string[] = []
  const outbox: Record<string, unknown> = {}
  let task = pending(input)
  const client = recordingClient(input, requests)
  // 只记录事务端口收到的写入，认领结果由合成存储回执指定。
  const tx = {
    async claimTask(_id: string, _version: number, data: Partial<TaskRecord>) {
      if (input.claim === false) return null
      task = { ...task, ...data }
      return task
    },
    async findOutbox(_id: string, operation: string) {
      return { id: operation }
    },
    async updateOutbox(id: string, data: { status: string }) {
      outbox[id] = data.status
    },
    async insertEvent(_scope: unknown, _id: string, type: string) {
      events.push(type)
    },
    async releaseBudget(id: string) {
      releases.push(id)
      return []
    },
  }
  const runtime = {
    scope: { workspaceId: 'ws7', ownerNamespace: 'ns_a', workbench: 'jm', projectId: 'p7' },
    store: { transaction: (fn: (port: typeof tx) => Promise<unknown>) => fn(tx) },
    gateway: {
      lookup: (record: TaskRecord) =>
        client.lookupExecution({ ...input.lookup, idempotencyKey: record.intentKey }),
      get: async () => ({ kind: 'found', execution: input.execution }),
      events: async () => ({ kind: 'events', events: [] }),
    },
  } as unknown as TaskRuntime
  const decision = await lookupAndResume(runtime, task, now)
  return {
    requests,
    decision,
    status: task.status,
    unknown: task.submissionUnknown,
    executionId: task.executionId,
    progress: task.progress,
    outbox,
    events,
    releases,
  }
})
