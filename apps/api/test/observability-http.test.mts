import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { createApiClient, type ApiClient, type ApiResponse } from './support/identity-http-client.mts'
import { privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import {
  assertAuditExport,
  digestOf,
  observabilityPath,
  startOutboundCapture,
  tasksPath,
  templatesPath,
  waitForMetrics,
  waitForTrace,
  type ObservabilityRecord,
  type OutboundCapture,
} from './support/observability-http-fixtures.mts'
import {
  assertNoGrantLinks,
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'

const SECRET_DIALOG = '合成私密对话-禁止写日志-9f2c'
const SIGNED_MATERIAL = 'https://media-grants.optisensus.invalid/source/secret?signature=SIG_SECRET_7b1e'

let capture: OutboundCapture
let h: TaskHarness

before(async () => {
  capture = await startOutboundCapture()
  h = await startTaskHarness({
    extraEnv: {
      LANGFUSE_BASE_URL: capture.url,
      LANGFUSE_HOST: capture.url,
      LANGFUSE_PUBLIC_KEY: 'pk-lf-synthetic',
      LANGFUSE_SECRET_KEY: 'sk-lf-synthetic',
      OTEL_EXPORTER_OTLP_ENDPOINT: capture.url,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${capture.url}/v1/traces`,
    },
  })
})

after(async () => {
  await h?.close()
  await capture?.close()
})

function recordOf(records: readonly ObservabilityRecord[], action: string): ObservabilityRecord {
  const found = records.find((record) => record.action === action)
  assert.ok(found, `缺少操作记录 ${action}`)
  return found!
}

function exportRecordOf(records: readonly ObservabilityRecord[], action: string): ObservabilityRecord {
  const found = records.find((record) => record.action === action)
  assert.ok(found, `导出缺少审计记录 ${action}`)
  return found!
}

function assertDuration(record: ObservabilityRecord): void {
  assert.equal(typeof record.durationMs, 'number')
  assert.ok(record.durationMs >= 0)
}

type TaskTrace = { taskId: string; executionId: string; output: Record<string, unknown> }

type TraceSetup = {
  readonly traceId: string
  readonly templateId: string
  readonly updateBody: Record<string, unknown>
  readonly snapshot: Record<string, unknown>
  readonly task: TaskTrace
  readonly secrets: readonly string[]
}

async function createSensitiveTemplate(
  client: ApiClient,
  sc: TaskScenario,
  snapshot: Record<string, unknown>,
): Promise<string> {
  const response = await client.request(templatesPath(sc), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { kind: 'workflow', name: '分镜流程', snapshot },
  })
  assert.equal(response.status, 201, response.text)
  return (response.body as { template: { templateId: string } }).template.templateId
}

async function runTaskTrace(client: ApiClient, sc: TaskScenario, traceId: string): Promise<TaskTrace> {
  const intentKey = `obs-trace-ic-${randomUUID()}`
  const created = await client.request(tasksPath(sc), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    headers: { 'X-Trace-Id': traceId },
    body: jpegBody(intentKey, { taskKind: 'node_frame' }),
  })
  assert.equal(created.headers.get('x-trace-id'), traceId)
  const task = taskOf(created, 201)
  const first = taskOf(await h.postAction(sc, task.id, 'reconcile'), 200)
  assert.equal(first.status, 'accepted')
  assert.ok(first.executionId)
  const submit = h.simulator.submissionsFor(intentKey)[0]
  assert.ok(submit)
  assert.equal((submit.body as { context: { traceId: string } }).context.traceId, traceId)
  h.simulator.complete(first.executionId)
  const finishedResponse = await h.postAction(sc, task.id, 'reconcile')
  const finished = taskOf(finishedResponse, 200)
  assert.equal(finished.status, 'succeeded')
  assert.equal(finished.progress, 100)
  assert.ok(finished.output)
  assertNoGrantLinks(finishedResponse.body, '任务终态')
  return { taskId: task.id, executionId: first.executionId, output: finished.output }
}

async function prepareTrace(client: ApiClient, sc: TaskScenario): Promise<TraceSetup> {
  const traceId = randomUUID()
  const snapshot = { nodes: ['script'], note: SECRET_DIALOG, materialUrl: SIGNED_MATERIAL }
  const templateId = await createSensitiveTemplate(client, sc, snapshot)
  const updateBody = {
    kind: 'workflow',
    expectedVersion: 1,
    snapshot: { nodes: ['script', 'image'], note: SECRET_DIALOG, materialUrl: SIGNED_MATERIAL },
  }
  const updated = await client.request(`${templatesPath(sc)}/${templateId}`, {
    method: 'PATCH',
    cookie: sc.group.account.cookie,
    headers: { 'X-Trace-Id': traceId },
    body: updateBody,
  })
  assert.equal(updated.status, 200, updated.text)
  assert.equal(updated.headers.get('x-trace-id'), traceId)
  assert.equal((updated.body as { template: { version: number } }).template.version, 2)
  const task = await runTaskTrace(client, sc, traceId)
  const mediaRequests = h.simulator.requests.filter(
    (request) => request.path.startsWith('/v2/') || request.path.startsWith('/v3/'),
  )
  assert.ok(mediaRequests.length > 0)
  for (const request of mediaRequests) assert.equal(request.traceId, traceId)
  return {
    traceId,
    templateId,
    updateBody,
    snapshot,
    task,
    secrets: [SECRET_DIALOG, SIGNED_MATERIAL, sc.group.account.cookie, sessionSecret, privatePem],
  }
}

function mainTraceReady(rows: readonly ObservabilityRecord[]): boolean {
  return (
    rows.some((row) => row.action === 'update_template') &&
    rows.some((row) => row.action === 'create_task') &&
    rows.some((row) => row.action === 'reconcile_task' && row.resultSummary?.status === 'succeeded') &&
    rows.some((row) => row.action === 'platform.submit') &&
    rows.some((row) => row.action === 'platform.get' && row.resultSummary?.status === 'succeeded') &&
    rows.filter((row) => row.action === 'http.request').length >= 2
  )
}

function assertTracePrivacy(records: readonly ObservabilityRecord[]): void {
  const text = JSON.stringify(records)
  for (const marker of ['ownerNamespace', SECRET_DIALOG, SIGNED_MATERIAL]) {
    assert.ok(!text.includes(marker), `追踪记录不得包含敏感内容 ${marker}`)
  }
}

function assertConfigAudit(
  records: readonly ObservabilityRecord[],
  sc: TaskScenario,
  setup: TraceSetup,
): void {
  const configAudit = recordOf(records, 'update_template')
  assert.equal(configAudit.traceId, setup.traceId)
  assert.equal(configAudit.category, 'audit')
  assert.equal(configAudit.actorId, sc.group.account.userId)
  assert.equal(configAudit.resourceType, 'template')
  assert.equal(configAudit.resourceId, setup.templateId)
  assert.equal(configAudit.resourceVersion, 2)
  assert.equal(configAudit.requestDigest, digestOf(setup.updateBody))
  assert.deepEqual(configAudit.resultSummary, {
    kind: 'workflow',
    name: '分镜流程',
    templateId: setup.templateId,
    version: 2,
  })
  assertDuration(configAudit)
}

function assertTaskAudits(
  records: readonly ObservabilityRecord[],
  sc: TaskScenario,
  setup: TraceSetup,
): void {
  const createAudit = recordOf(records, 'create_task')
  assert.equal(createAudit.actorId, sc.group.account.userId)
  assert.equal(createAudit.resourceType, 'task')
  assert.equal(createAudit.resourceId, setup.task.taskId)
  assert.equal(createAudit.resourceVersion, 1)
  assert.match(String(createAudit.requestDigest), /^[a-f0-9]{64}$/u)
  assert.equal(createAudit.resultSummary?.status, 'ready')
  assert.equal(createAudit.resultSummary?.replayed, false)
  assertDuration(createAudit)

  const finishedAudits = records.filter(
    (row) => row.action === 'reconcile_task' && row.resultSummary?.status === 'succeeded',
  )
  assert.ok(finishedAudits.length >= 1)
  const finishedAudit = finishedAudits.at(-1)!
  assert.equal(finishedAudit.actorId, sc.group.account.userId)
  assert.equal(finishedAudit.resourceId, setup.task.taskId)
  assert.ok(Number(finishedAudit.resourceVersion) >= 2)
  assert.equal(finishedAudit.resultSummary?.progress, 100)
  assert.equal(finishedAudit.resultSummary?.contentType, setup.task.output.contentType)
  assert.equal(finishedAudit.resultSummary?.sha256, setup.task.output.sha256)
  assert.equal(finishedAudit.resultSummary?.byteSize, setup.task.output.byteSize)
  assertDuration(finishedAudit)
}

function assertExternalRecords(
  records: readonly ObservabilityRecord[],
  sc: TaskScenario,
  setup: TraceSetup,
): void {
  const external = records.filter((row) => row.category === 'external_request')
  assert.ok(external.length >= 3)
  for (const row of external) {
    assert.equal(row.traceId, setup.traceId)
    assert.equal(row.actorId, sc.group.account.userId)
    assert.equal(row.resourceType, 'task')
    assert.equal(row.resourceId, setup.task.taskId)
    assert.equal(row.outcome, 'ok')
    assertDuration(row)
  }
  const submitRecord = external.find((row) => row.action === 'platform.submit')
  assert.equal(submitRecord?.resultSummary?.executionId, setup.task.executionId)
  const finalGet = external.find(
    (row) => row.action === 'platform.get' && row.resultSummary?.status === 'succeeded',
  )
  assert.equal(finalGet?.resultSummary?.contentType, setup.task.output.contentType)
  assert.equal(finalGet?.resultSummary?.sha256, setup.task.output.sha256)
}

function assertHttpRequestEvents(records: readonly ObservabilityRecord[]): void {
  const requestEvents = records.filter((row) => row.action === 'http.request')
  assert.ok(requestEvents.some((row) => row.category === 'event' && row.outcome === 'ok'))
}

async function assertExportedAudit(client: ApiClient, sc: TaskScenario, setup: TraceSetup): Promise<void> {
  const exportedResponse = await client.request(observabilityPath(sc, 'audit/export'), {
    cookie: sc.group.account.cookie,
  })
  assert.equal(exportedResponse.status, 200, exportedResponse.text)
  const exported = assertAuditExport(exportedResponse.body, setup.secrets)
  const exportedUpdate = exportRecordOf(exported, 'update_template')
  assert.equal(exportedUpdate.actorId, sc.group.account.userId)
  assert.equal(exportedUpdate.resourceVersion, 2)
  assert.equal(exportedUpdate.requestDigest, digestOf(setup.updateBody))
  assert.ok(exported.some((record) => record.action === 'reconcile_task' && record.traceId === setup.traceId))
}

function metricsReady(body: Record<string, unknown>): boolean {
  const taskQueue = body.taskQueue as { totalTasks?: number; succeededTasks?: number } | null
  const externalMetrics = body.externalRequests as { total?: number } | undefined
  const requestMetrics = body.requests as { total?: number } | undefined
  return (
    taskQueue?.totalTasks === 1 &&
    taskQueue.succeededTasks === 1 &&
    (externalMetrics?.total ?? 0) >= 5 &&
    (requestMetrics?.total ?? 0) >= 2
  )
}

async function assertMetrics(client: ApiClient, sc: TaskScenario): Promise<void> {
  const metrics = await waitForMetrics(client, sc, `projectId=${sc.project.id}`, metricsReady)
  assert.equal(metrics.status, 'ok')
  assert.deepEqual(metrics.scope, {
    workspaceId: sc.group.workspaceId,
    workbench: sc.group.workbench,
    projectId: sc.project.id,
  })
  const requestMetrics = metrics.requests as Record<string, number>
  assert.ok(requestMetrics.total! >= 2)
  assert.ok(requestMetrics.averageDurationMs! >= 0)
  assert.ok(requestMetrics.maxDurationMs! >= requestMetrics.averageDurationMs!)
  assert.ok(typeof requestMetrics.errorRate === 'number')
  const externalMetrics = metrics.externalRequests as Record<string, number>
  assert.ok(externalMetrics.total! >= 5)
  assert.equal(externalMetrics.errors, 0)
  assert.equal(externalMetrics.errorRate, 0)
  assert.ok(externalMetrics.averageDurationMs! >= 0)
  const taskQueue = metrics.taskQueue as Record<string, number>
  assert.equal(taskQueue.totalTasks, 1)
  assert.equal(taskQueue.succeededTasks, 1)
  assert.equal(taskQueue.failedTasks, 0)
  assert.equal(taskQueue.failedRate, 0)
  assert.equal(taskQueue.activeTasks, 0)
  assert.equal(taskQueue.backlog, 0)
}

function errorTraceReady(rows: readonly ObservabilityRecord[]): boolean {
  return rows.some(
    (row) =>
      row.category === 'error' &&
      row.action === 'update_template' &&
      row.errorCode === 'TEMPLATE_VERSION_CONFLICT',
  )
}

async function assertErrorTrace(client: ApiClient, sc: TaskScenario, setup: TraceSetup): Promise<string> {
  const errorTrace = randomUUID()
  const conflict = await client.request(`${templatesPath(sc)}/${setup.templateId}`, {
    method: 'PATCH',
    cookie: sc.group.account.cookie,
    headers: { 'X-Trace-Id': errorTrace },
    body: { kind: 'workflow', expectedVersion: 1, snapshot: setup.snapshot },
  })
  assert.equal(conflict.status, 409)
  assert.equal((conflict.body as { code: string }).code, 'TEMPLATE_VERSION_CONFLICT')
  const records = await waitForTrace(client, sc, errorTrace, errorTraceReady)
  const errorRecord = records.find((row) => row.category === 'error')
  assert.equal(errorRecord?.actorId, sc.group.account.userId)
  assert.equal(errorRecord?.traceId, errorTrace)
  assert.ok(typeof errorRecord?.durationMs === 'number' && errorRecord.durationMs >= 0)
  return errorTrace
}

async function probeLeakedQuery(client: ApiClient, sc: TaskScenario): Promise<void> {
  const response = await client.request(observabilityPath(sc, 'records?token=QUERY_SECRET_4c9d'), {
    cookie: sc.group.account.cookie,
    headers: { Authorization: 'Bearer HEADER_SECRET_8e2a' },
  })
  assert.equal(response.status, 400)
}

function assertSanitizedLogs(setup: TraceSetup, errorTrace: string): void {
  const logs = h.output()
  assert.ok(logs.includes(setup.traceId), '结构化日志应按 traceId 关联')
  assert.ok(logs.includes('"event":"templates.audit"'))
  assert.ok(logs.includes('"event":"http.request"'))
  assert.ok(logs.includes(errorTrace))
  for (const secret of setup.secrets) {
    assert.ok(!logs.includes(secret), `日志不得包含敏感值 ${secret}`)
  }
  for (const marker of [
    'Bearer ',
    'media-grants.optisensus.invalid',
    'media-grants.simulator.invalid',
    'SIG_SECRET_7b1e',
    'QUERY_SECRET_4c9d',
    'HEADER_SECRET_8e2a',
  ]) {
    assert.ok(!logs.includes(marker), `日志不得包含敏感标记 ${marker}`)
  }
}

test('同 traceId 关联配置修改、任务执行与外部请求，业务审计、指标、日志脱敏和 Langfuse 零出站', async () => {
  const sc = await h.scenario('ic')
  const client = createApiClient(h.base)
  const setup = await prepareTrace(client, sc)

  const records = await waitForTrace(client, sc, setup.traceId, mainTraceReady)
  assertTracePrivacy(records)
  assertConfigAudit(records, sc, setup)
  assertTaskAudits(records, sc, setup)
  assertExternalRecords(records, sc, setup)
  assertHttpRequestEvents(records)
  await assertExportedAudit(client, sc, setup)
  await assertMetrics(client, sc)

  const errorTrace = await assertErrorTrace(client, sc, setup)
  await probeLeakedQuery(client, sc)
  assertSanitizedLogs(setup, errorTrace)
  assert.equal(
    capture.requests.length,
    0,
    `Langfuse/OTLP 不得收到普通调用或报错: ${capture.requests.join(',')}`,
  )
})

test('跨空间查询、跨项目指标与跨工作台访问均被拒且不泄露归属信息', async () => {
  const sc = await h.scenario('ic')
  const other = await h.scenario('jm')
  const client = createApiClient(h.base)
  const foreignTrace = await client.request(observabilityPath(other, `traces/${randomUUID()}`), {
    cookie: other.group.account.cookie,
  })
  assert.equal(foreignTrace.status, 404)
  assert.equal((foreignTrace.body as { code: string }).code, 'TRACE_NOT_FOUND')
  const foreignRecords = await client.request(observabilityPath(other, `records?traceId=${randomUUID()}`), {
    cookie: other.group.account.cookie,
  })
  assert.equal(foreignRecords.status, 200)
  assert.deepEqual((foreignRecords.body as { records: unknown[] }).records, [])

  const crossProject = await client.request(observabilityPath(sc, `metrics?projectId=${other.project.id}`), {
    cookie: sc.group.account.cookie,
  })
  assert.equal(crossProject.status, 403)
  assert.equal((crossProject.body as { code: string }).code, 'PROJECT_FORBIDDEN')
  assert.ok(!crossProject.text.includes(other.group.namespace))

  const crossWorkspace = await client.request(observabilityPath(other, 'records'), {
    cookie: sc.group.account.cookie,
  })
  assert.equal(crossWorkspace.status, 403)
  assert.equal((crossWorkspace.body as { code: string }).code, 'WORKBENCH_FORBIDDEN')
  assert.ok(!crossWorkspace.text.includes(other.group.namespace))

  const crossTrace = await client.request(
    observabilityPath(sc, `traces/${randomUUID()}?projectId=${other.project.id}`),
    { cookie: sc.group.account.cookie },
  )
  assert.equal(crossTrace.status, 403)
  assert.equal((crossTrace.body as { code: string }).code, 'PROJECT_FORBIDDEN')

  const anonymous = await client.request(observabilityPath(sc, 'records'))
  assert.equal(anonymous.status, 401)
  assert.ok(!anonymous.text.includes(sc.group.namespace))

  const badQuery: ApiResponse = await client.request(observabilityPath(sc, 'records?unknown=1'), {
    cookie: sc.group.account.cookie,
  })
  assert.equal(badQuery.status, 400)
  assert.equal((badQuery.body as { code: string }).code, 'INVALID_INPUT')
})
