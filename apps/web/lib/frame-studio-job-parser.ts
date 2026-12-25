import { asRecord, type JsonRecord } from './identity-client.ts'
import type { StudioJobOutput, StudioJobReservation, StudioJobView } from './frame-studio-api-types.ts'
import { missing, numberField, parseMapping, parseTime, stringOf } from './frame-studio-api-primitives.ts'

type PlayerVersion = NonNullable<StudioJobView['intentContext']['playerVersion']>

function stringOutputFields(row: JsonRecord) {
  const out: { format?: string; contentType?: string; sha256?: string; objectVersion?: string } = {}
  const format = stringOf(row.format)
  if (format !== undefined) out.format = format
  const contentType = stringOf(row.contentType)
  if (contentType !== undefined) out.contentType = contentType
  const sha256 = stringOf(row.sha256)
  if (sha256 !== undefined) out.sha256 = sha256
  const objectVersion = stringOf(row.objectVersion)
  if (objectVersion !== undefined) out.objectVersion = objectVersion
  return out
}

function numericOutputFields(row: JsonRecord) {
  const out: { byteSize?: number; width?: number; height?: number } = {}
  if (typeof row.byteSize === 'number') out.byteSize = row.byteSize
  if (typeof row.width === 'number') out.width = row.width
  if (typeof row.height === 'number') out.height = row.height
  return out
}

function parseJobOutput(value: unknown): StudioJobOutput | null {
  if (value === null || value === undefined) return null
  const row = asRecord(value)
  if (!row) return null
  const actual = parseTime(row.actual)
  const verification = asRecord(row.verification)
  const registration = asRecord(row.registration)
  const usage = asRecord(row.usage)
  return {
    ...stringOutputFields(row),
    ...numericOutputFields(row),
    ...(actual === undefined ? {} : { actual }),
    ...(verification === undefined ? {} : { verification }),
    ...(registration === undefined ? {} : { registration }),
    ...(usage === undefined ? {} : { usage }),
  }
}

type ReservationFields = {
  readonly reservationId: string
  readonly model: string
  readonly unit: string
  readonly status: string
  readonly estimatedAmount: number
  readonly settledAmount: number
}

function reservationFieldsOf(row: JsonRecord): ReservationFields | undefined {
  const fields = {
    reservationId: stringOf(row.reservationId),
    model: stringOf(row.model),
    unit: stringOf(row.unit),
    status: stringOf(row.status),
    estimatedAmount: numberField(row.estimatedAmount),
    settledAmount: numberField(row.settledAmount),
  }
  if (missing(Object.values(fields))) return undefined
  return {
    reservationId: fields.reservationId!,
    model: fields.model!,
    unit: fields.unit!,
    status: fields.status!,
    estimatedAmount: fields.estimatedAmount!,
    settledAmount: fields.settledAmount!,
  }
}

function parseReservation(value: unknown): StudioJobReservation | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const fields = reservationFieldsOf(row)
  if (!fields) return undefined
  const releasedAmount = numberField(row.reversedAmount ?? row.releasedAmount) ?? 0
  const measuredRaw = row.measuredQuantity
  const measuredQuantity =
    typeof measuredRaw === 'number' && Number.isFinite(measuredRaw) ? measuredRaw : null
  const releaseReason = typeof row.releaseReason === 'string' ? row.releaseReason : null
  return { ...fields, measuredQuantity, releasedAmount, releaseReason }
}

type JobHeader = {
  readonly jobId: string
  readonly intentKey: string
  readonly status: string
  readonly progress: number
  readonly createdAt: string
}

function jobHeaderFieldsOf(row: JsonRecord): JobHeader | undefined {
  const jobId = stringOf(row.jobId)
  const intentKey = stringOf(row.intentKey)
  const status = stringOf(row.status)
  const progress = numberField(row.progress)
  const createdAt = stringOf(row.createdAt)
  if (missing([jobId, intentKey, status, progress, createdAt])) return undefined
  return {
    jobId: jobId!,
    intentKey: intentKey!,
    status: status!,
    progress: progress!,
    createdAt: createdAt!,
  }
}

function jobSourceOptions(row: JsonRecord) {
  const out: {
    fileName?: string
    sha256?: string
    byteSize?: number
    objectVersion?: string
    width?: number
    height?: number
    authorizationState?: string
    authorizationExpiresAt?: string
  } = {}
  const fileName = stringOf(row.fileName)
  if (fileName !== undefined) out.fileName = fileName
  const sha256 = stringOf(row.sha256)
  if (sha256 !== undefined) out.sha256 = sha256
  if (typeof row.byteSize === 'number') out.byteSize = row.byteSize
  const objectVersion = stringOf(row.objectVersion)
  if (objectVersion !== undefined) out.objectVersion = objectVersion
  if (typeof row.width === 'number') out.width = row.width
  if (typeof row.height === 'number') out.height = row.height
  const authorizationState = stringOf(row.authorizationState)
  if (authorizationState !== undefined) out.authorizationState = authorizationState
  const authorizationExpiresAt = stringOf(row.authorizationExpiresAt)
  if (authorizationExpiresAt !== undefined) out.authorizationExpiresAt = authorizationExpiresAt
  return out
}

function parseJobSource(value: unknown): StudioJobView['source'] | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const versionId = stringOf(row.versionId)
  if (versionId === undefined) return undefined
  return { versionId, ...jobSourceOptions(row) }
}

function playerFieldsOf(row: JsonRecord): PlayerVersion | undefined {
  const versionId = stringOf(row.versionId)
  const fileName = stringOf(row.fileName)
  const kind = stringOf(row.kind)
  const marker = stringOf(row.marker)
  if (missing([versionId, fileName, kind, marker])) return undefined
  return { versionId: versionId!, fileName: fileName!, kind: kind!, marker: marker! }
}

function attachmentsOf(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined
  const attachments: Record<string, unknown>[] = []
  for (const entry of value) {
    const row = asRecord(entry)
    if (row !== undefined) attachments.push(row)
  }
  return attachments
}

function reservationsOf(value: unknown): StudioJobReservation[] | undefined {
  const budget = asRecord(value)
  if (!budget) return []
  const raw = Array.isArray(budget.reservations) ? budget.reservations : []
  const reservations: StudioJobReservation[] = []
  for (const entry of raw) {
    const parsed = parseReservation(entry)
    if (!parsed) return undefined
    reservations.push(parsed)
  }
  return reservations
}

function parseJobError(value: unknown):
  | {
      readonly code?: string
      readonly message?: string
      readonly retryable?: boolean
      readonly settlement?: string
    }
  | null
  | undefined {
  if (value === null || value === undefined) return null
  const row = asRecord(value)
  if (!row) return undefined
  const code = stringOf(row.code)
  const message = stringOf(row.message)
  const retryable = typeof row.retryable === 'boolean' ? row.retryable : undefined
  const settlement = stringOf(row.settlement)
  return {
    ...(code === undefined ? {} : { code }),
    ...(message === undefined ? {} : { message }),
    ...(retryable === undefined ? {} : { retryable }),
    ...(settlement === undefined ? {} : { settlement }),
  }
}

function intentPrefixFields(
  row: JsonRecord,
  playerVersion: PlayerVersion | undefined,
  mapping: StudioJobView['intentContext']['mapping'],
  requestPoint: StudioJobView['intentContext']['requestPoint'],
) {
  return {
    ...(typeof row.projectRevision === 'number' ? { projectRevision: row.projectRevision } : {}),
    ...(playerVersion === undefined ? {} : { playerVersion }),
    ...(mapping === undefined ? {} : { mapping }),
    ...(requestPoint === undefined ? {} : { requestPoint }),
  }
}

function intentAttachmentFields(
  row: JsonRecord,
  attachments: readonly Record<string, unknown>[] | undefined,
) {
  return {
    ...(typeof row.attachmentsBefore === 'number' ? { attachmentsBefore: row.attachmentsBefore } : {}),
    ...(typeof row.attachmentCount === 'number' ? { attachmentCount: row.attachmentCount } : {}),
    ...(attachments === undefined ? {} : { attachments }),
  }
}

function parseIntentContext(row: JsonRecord): StudioJobView['intentContext'] | undefined {
  const playerRow = asRecord(row.playerVersion)
  const playerVersion = playerRow === undefined ? undefined : playerFieldsOf(playerRow)
  if (playerRow !== undefined && playerVersion === undefined) return undefined
  const mapping = parseMapping(row.mapping)
  const requestPoint = parseTime(row.requestPoint)
  const attachments = attachmentsOf(row.attachments)
  return {
    ...intentPrefixFields(row, playerVersion, mapping, requestPoint),
    ...intentAttachmentFields(row, attachments),
  }
}

function jobRuntimeFields(row: JsonRecord) {
  return {
    executionId: typeof row.executionId === 'string' ? row.executionId : null,
    executionStatus: typeof row.executionStatus === 'string' ? row.executionStatus : null,
    usageId: typeof row.usageId === 'string' ? row.usageId : null,
    terminalAt: typeof row.terminalAt === 'string' ? row.terminalAt : null,
    cancelRequested: row.cancelRequested === true,
    cancelState: typeof row.cancelState === 'string' ? row.cancelState : null,
  }
}

function parseJobView(value: unknown): StudioJobView | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const header = jobHeaderFieldsOf(row)
  if (!header) return undefined
  const source = parseJobSource(row.source)
  if (!source) return undefined
  const intentRow = asRecord(row.intentContext)
  if (!intentRow) return undefined
  const intentContext = parseIntentContext(intentRow)
  if (!intentContext) return undefined
  const reservations = reservationsOf(row.budget)
  if (reservations === undefined) return undefined
  const error = parseJobError(row.error)
  if (error === undefined) return undefined
  const reconciliation = asRecord(row.reconciliation)
  return {
    ...header,
    ...jobRuntimeFields(row),
    error,
    output: parseJobOutput(row.output),
    source,
    intentContext,
    reservations,
    ...(reconciliation === undefined ? {} : { reconciliation }),
  }
}

export function parseStudioJob(payload: unknown): { job: StudioJobView; replayed: boolean } | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const job = parseJobView(row.job)
  if (!job) return undefined
  return { job, replayed: row.replayed === true }
}

export function parseStudioJobEnvelope(payload: unknown): { job: StudioJobView } | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const job = parseJobView(row.job)
  return job === undefined ? undefined : { job }
}

export function parseStudioJobs(payload: unknown): StudioJobView[] | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok' || !Array.isArray(row.jobs)) return undefined
  const jobs: StudioJobView[] = []
  for (const entry of row.jobs) {
    const job = parseJobView(entry)
    if (!job) return undefined
    jobs.push(job)
  }
  return jobs
}

export function parseStudioJobResult(value: unknown): { job: StudioJobView } | undefined {
  return parseStudioJobEnvelope(value)
}
