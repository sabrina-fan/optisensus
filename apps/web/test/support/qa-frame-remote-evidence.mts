import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { redact } from './qa-frame-reopen-evidence.mts'
import type { QaFrameRemoteServices } from './qa-frame-remote-services.mts'

type Json = Record<string, unknown>

function recordOf(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}
}

function eventsOf(value: unknown): Json[] {
  const record = recordOf(value)
  return Array.isArray(record.events) ? (record.events as Json[]) : []
}

function eventsFromReconciliation(reconciliation: Json): Json[] {
  return eventsOf(reconciliation.events)
}

function reservationsFromReconciliation(reconciliation: Json): Json[] {
  const usage = recordOf(reconciliation.usageSummary)
  return Array.isArray(usage.reservations) ? (usage.reservations as Json[]) : []
}

function usageDetailFromReconciliation(reconciliation: Json): Json {
  const platform = recordOf(reconciliation.platform)
  return recordOf(recordOf(platform.usage).body)
}

export function assertMeasuredSettlement(reconciliation: Json, label: string): void {
  const usage = recordOf(reconciliation.usageSummary)
  const totals = recordOf(usage.totals)
  assert.equal(totals.reservedAmount, 0, `${label} 不应残留预留`)
  assert.ok(Number(totals.settledAmount) > 0, `${label} 应结算实测用量`)
  const reservations = reservationsFromReconciliation(reconciliation)
  assert.equal(reservations.length, 2, `${label} 应有两笔业务预留`)
  assert.ok(
    reservations.every((reservation) => reservation.status === 'settled'),
    `${label} 两笔业务预留都应结算`,
  )
  const events = eventsFromReconciliation(reconciliation)
  assert.ok(
    events.some((event) => event.type === 'task.budget_settled'),
    `${label} 应写入 task.budget_settled`,
  )
  assert.ok(
    !events.some((event) => event.type === 'task.budget_review_required'),
    `${label} 不应进入人工核对`,
  )
  const usageDetail = usageDetailFromReconciliation(reconciliation)
  const receipts = Array.isArray(usageDetail.receipts) ? (usageDetail.receipts as Json[]) : []
  assert.ok(receipts.length > 0, `${label} 平台应返回实测回执`)
  const meters = receipts.flatMap((receipt) =>
    Array.isArray(receipt.meters) ? (receipt.meters as Json[]) : [],
  )
  assert.ok(
    meters.some(
      (meter) => meter.unit === 'compute_ms' && meter.source === 'measured' && Number(meter.quantity) > 0,
    ),
    `${label} 应记录正数 compute_ms 实测量`,
  )
  assert.ok(
    meters.some((meter) => meter.unit === 'provider_fee_micros' && meter.source === 'measured'),
    `${label} 应记录 provider_fee_micros 实测量`,
  )
  const job = recordOf(recordOf(reconciliation.job).job)
  assert.equal(recordOf(job.reconciliation).settlement, 'settled', `${label} 对账应为已结算`)
}

export function assertReleasedReconciliation(reconciliation: Json, label: string): void {
  const reservations = reservationsFromReconciliation(reconciliation)
  assert.equal(reservations.length, 2, `${label} 应有两笔业务预留`)
  assert.ok(
    reservations.every(
      (reservation) => reservation.status === 'released' && Number(reservation.settledAmount) === 0,
    ),
    `${label} 两笔业务预留都应释放且零结算`,
  )
  const events = eventsFromReconciliation(reconciliation)
  assert.ok(
    events.some((event) => event.type === 'task.budget_released'),
    `${label} 应写入 task.budget_released`,
  )
  assert.ok(
    !events.some((event) => event.type === 'task.budget_settled'),
    `${label} 不应写入 task.budget_settled`,
  )
  const job = recordOf(recordOf(reconciliation.job).job)
  assert.equal(recordOf(job.reconciliation).settlement, 'released', `${label} 对账应为已释放`)
}

function attemptIdsOf(events: readonly Json[]): string[] {
  const ids = new Set<string>()
  for (const event of events) {
    if (typeof event.attemptId === 'string' && event.attemptId.length > 0) ids.add(event.attemptId)
  }
  return [...ids].sort()
}

function traceIdOf(platform: Json): string {
  const events = recordOf(platform.events)
  const body = recordOf(events.body)
  for (const event of eventsOf(body)) {
    const payload = recordOf(event.payload)
    if (typeof payload.traceId === 'string' && payload.traceId.length > 0) return payload.traceId
  }
  return ''
}

async function versionEvidence(services: QaFrameRemoteServices, versionId: string): Promise<Json> {
  try {
    const response = await services.remote.getVersion(versionId)
    return { versionId, httpStatus: response.status, body: redact(response.body) as Json }
  } catch (error) {
    return { versionId, error: error instanceof Error ? error.message : String(error) }
  }
}

async function platformEvidence(services: QaFrameRemoteServices, job: Json): Promise<Json> {
  const executionId = typeof job.executionId === 'string' ? job.executionId : ''
  const usageId = typeof job.usageId === 'string' ? job.usageId : ''
  if (executionId.length === 0) return { execution: null, events: null, usage: null }
  const execution = await services.remote.getExecution(executionId)
  const events = await services.remote.listEvents(executionId, 0)
  const usage = usageId.length === 0 ? null : await services.remote.usageDetail(usageId)
  const eventList = eventsOf(events.body)
  return {
    execution: { httpStatus: execution.status, body: redact(execution.body) },
    events: {
      httpStatus: events.status,
      attemptIds: attemptIdsOf(eventList),
      attemptCount: attemptIdsOf(eventList).length,
      body: redact(events.body),
    },
    usage: usage === null ? null : { httpStatus: usage.status, body: redact(usage.body) },
  }
}

function versionIdsOf(job: Json, platform: Json): string[] {
  const source = recordOf(job.source)
  const output = recordOf(job.output)
  const registration = recordOf(output.registration)
  const execution = recordOf(platform.execution)
  const executionBody = recordOf(execution.body)
  const executionOutput = recordOf(executionBody.output)
  return [
    ...new Set(
      [
        source.versionId,
        output.objectVersion,
        registration.platformVersionId,
        executionOutput.objectVersion,
      ].filter((value): value is string => typeof value === 'string' && value.length > 0),
    ),
  ]
}

async function assetResponse(services: QaFrameRemoteServices, projectId: string): Promise<Json> {
  const path = `${services.jobApiPath(projectId).replace(/\/frame-jobs$/u, '')}/assets`
  const response = await services.api(path, { cookie: services.account.cookie })
  return { status: response.status, body: redact(response.body) as Json }
}

export async function collectRemoteReconciliation(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
): Promise<Json> {
  const base = `${services.jobApiPath(projectId)}/${encodeURIComponent(jobId)}`
  const jobResponse = await services.api(base, { cookie: services.account.cookie })
  const eventsResponse = await services.api(`${base}/events`, { cookie: services.account.cookie })
  const usage = await services.usageSummary(projectId, jobId)
  const job = recordOf(recordOf(jobResponse.body).job)
  const platform = await platformEvidence(services, job)
  const versionIds = versionIdsOf(job, platform)
  const versions = await Promise.all(
    versionIds.map(async (versionId) => versionEvidence(services, versionId)),
  )
  const traceId = traceIdOf(platform)
  return {
    jobId,
    traceId,
    jobHttpStatus: jobResponse.status,
    eventsHttpStatus: eventsResponse.status,
    job: redact(jobResponse.body) as Json,
    events: redact(eventsResponse.body) as Json,
    assets: await assetResponse(services, projectId),
    usageSummary: redact(usage) as Json,
    platform,
    versions,
  }
}

export async function collectRemoteBackendSummary(
  services: QaFrameRemoteServices,
  projectId: string,
  jobIds: readonly string[],
): Promise<Json> {
  const usage = await services.usageSummary(projectId)
  const jobs = await Promise.all(
    jobIds.map(async (jobId) => {
      const response = await services.api(`${services.jobApiPath(projectId)}/${jobId}`, {
        cookie: services.account.cookie,
      })
      const job = recordOf(recordOf(response.body).job)
      return {
        jobId,
        status: job.status,
        executionId: job.executionId,
        usageId: job.usageId,
        attempts: job.attempts,
        terminalAt: job.terminalAt,
        reconciliation: job.reconciliation,
      }
    }),
  )
  return { jobs, usageSummary: redact(usage) as Json }
}

export async function writeRemoteJson(evidenceDir: string, name: string, value: unknown): Promise<void> {
  assert.ok(!name.includes('..') && !name.startsWith('/'), '证据文件名不合法')
  await mkdir(evidenceDir, { recursive: true })
  await writeFile(resolve(evidenceDir, name), `${JSON.stringify(value, null, 2)}\n`)
}
