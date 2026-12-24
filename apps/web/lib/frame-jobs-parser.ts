import { asRecord } from './identity-client.ts'
import {
  asBoolean,
  asNullableString,
  asNumber,
  asObject,
  asString,
  parseArray,
  parseError,
  parseMapping,
  parseOutbox,
  parseOutput,
  parsePlayerVersion,
  parseReservation,
  parseTime,
} from './frame-jobs-parse-parts.ts'
import type { FrameJobEvent, FrameJobSummary, FrameJobView } from './frame-jobs-types.ts'

type JobCore = Omit<
  FrameJobView,
  | 'intentContext'
  | 'source'
  | 'selection'
  | 'outputPolicy'
  | 'writePolicy'
  | 'retryPolicy'
  | 'outbox'
  | 'budget'
  | 'reconciliation'
>

type JobRest = Pick<
  FrameJobView,
  | 'intentContext'
  | 'source'
  | 'selection'
  | 'outputPolicy'
  | 'writePolicy'
  | 'retryPolicy'
  | 'outbox'
  | 'budget'
  | 'reconciliation'
>

type Complete<T> = { [K in keyof T]: Exclude<T[K], undefined> }

function complete<T extends Record<string, unknown>>(value: T): Complete<T> | undefined {
  return Object.values(value).includes(undefined) ? undefined : (value as Complete<T>)
}

function parseIntentContext(value: unknown): FrameJobView['intentContext'] | undefined {
  const row = asObject(value)
  if (!row) return undefined
  return complete({
    projectRevision: asNumber(row.projectRevision),
    playerVersion: parsePlayerVersion(row.playerVersion),
    mapping: parseMapping(row.mapping),
    requestPoint: parseTime(row.requestPoint),
    attachmentsBefore: asNumber(row.attachmentsBefore),
    attachmentCount: asNumber(row.attachmentCount),
  })
}

function parseSource(value: unknown): FrameJobView['source'] | undefined {
  const row = asObject(value)
  if (!row) return undefined
  const parsed = complete({
    assetId: asNullableString(row.assetId),
    versionId: asString(row.versionId),
    sha256: asString(row.sha256),
    byteSize: asNumber(row.byteSize),
    objectVersion: asString(row.objectVersion),
    authorizationState: asString(row.authorizationState),
    authorizationExpiresAt: asString(row.authorizationExpiresAt),
  })
  if (!parsed) return undefined
  const width = asNumber(row.width)
  const height = asNumber(row.height)
  return {
    ...parsed,
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  }
}

function parseReconciliation(value: unknown): FrameJobView['reconciliation'] | undefined {
  const row = asObject(value)
  if (!row) return undefined
  const attachmentRow = asObject(row.attachments)
  if (!attachmentRow) return undefined
  const top = complete({
    businessTask: asString(row.businessTask),
    businessAttempts: asNumber(row.businessAttempts),
    platformExecution: asString(row.platformExecution),
    platformAttempts: asString(row.platformAttempts),
    registration: asString(row.registration),
    settlement: asString(row.settlement),
  })
  const attachments = complete({
    before: asNumber(attachmentRow.before),
    attached: asNumber(attachmentRow.attached),
    total: asNumber(attachmentRow.total),
    limit: asNumber(attachmentRow.limit),
  })
  if (!top || !attachments) return undefined
  return { ...top, attachments }
}

function parseJobCore(row: Record<string, unknown>): JobCore | undefined {
  return complete({
    jobId: asString(row.jobId),
    intentKey: asString(row.intentKey),
    taskKind: asString(row.taskKind),
    operation: asString(row.operation),
    status: asString(row.status),
    progress: asNumber(row.progress),
    executionId: asNullableString(row.executionId),
    executionStatus: asNullableString(row.executionStatus),
    usageId: asNullableString(row.usageId),
    output: parseOutput(row.output),
    error: parseError(row.error),
    cancelRequested: asBoolean(row.cancelRequested),
    cancelState: asNullableString(row.cancelState),
    attempts: asNumber(row.attempts),
    createdAt: asString(row.createdAt),
    updatedAt: asString(row.updatedAt),
    terminalAt: asNullableString(row.terminalAt),
  })
}

function parseJobRest(row: Record<string, unknown>): JobRest | undefined {
  const budget = asObject(row.budget)
  const reservations = parseArray(budget?.reservations, parseReservation)
  const rest = complete({
    intentContext: parseIntentContext(row.intentContext),
    source: parseSource(row.source),
    selection: asObject(row.selection),
    outputPolicy: asObject(row.outputPolicy),
    writePolicy: asObject(row.writePolicy),
    retryPolicy: asObject(row.retryPolicy),
    outbox: parseArray(row.outbox, parseOutbox),
    reservations,
    reconciliation: parseReconciliation(row.reconciliation),
  })
  if (!rest) return undefined
  const { reservations: parsedReservations, ...fields } = rest
  return { ...fields, budget: { reservations: parsedReservations } }
}

export function parseFrameJob(value: unknown): FrameJobView | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const core = parseJobCore(row)
  const rest = parseJobRest(row)
  if (!core || !rest) return undefined
  return { ...core, ...rest }
}

export function parseJobEnvelope(payload: unknown): { job: FrameJobView; replayed: boolean } | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const job = parseFrameJob(row.job)
  if (!job) return undefined
  return { job, replayed: row.replayed === true }
}

export function parseJobsEnvelope(payload: unknown): FrameJobView[] | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  return parseArray(row.jobs, parseFrameJob)
}

export function parseFrameJobEvent(value: unknown): FrameJobEvent | undefined {
  const row = asObject(value)
  if (!row) return undefined
  const parsed = complete({
    seq: asNumber(row.seq),
    type: asString(row.type),
    payload: asObject(row.payload),
    createdAt: asString(row.createdAt),
  })
  return parsed
}

function parseSummary(value: unknown): FrameJobSummary | undefined {
  const row = asObject(value)
  if (!row) return undefined
  return complete({
    jobId: asString(row.jobId),
    status: asString(row.status),
    progress: asNumber(row.progress),
    executionId: asNullableString(row.executionId),
    executionStatus: asNullableString(row.executionStatus),
    usageId: asNullableString(row.usageId),
    error: parseError(row.errorJson),
    terminalAt: asNullableString(row.terminalAt),
    updatedAt: asString(row.updatedAt),
  })
}

export function parseEventsEnvelope(
  payload: unknown,
): { job: FrameJobSummary; events: FrameJobEvent[]; nextAfter: number } | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const parsed = complete({
    job: parseSummary(row.job),
    events: parseArray(row.events, parseFrameJobEvent),
    nextAfter: asNumber(row.nextAfter),
  })
  return parsed
}
