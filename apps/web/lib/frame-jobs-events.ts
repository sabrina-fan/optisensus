import {
  isTerminalStatus,
  type FrameJobErrorInfo,
  type FrameJobEvent,
  type FrameJobView,
  type FrameMediaTime,
} from './frame-jobs-types.ts'

type ErrorObject = NonNullable<FrameJobErrorInfo>

export type FrameEventStreamState = {
  readonly job: FrameJobView
  readonly events: FrameJobEvent[]
  readonly lastSeq: number
  readonly added: FrameJobEvent[]
}

export type SseFrame = {
  readonly id?: string
  readonly event?: string
  readonly data?: string
}

function clampProgress(value: unknown, current: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return current
  return Math.max(current, Math.min(100, Math.max(0, Math.floor(value))))
}

function stringField(payload: Record<string, unknown>, key: string): string | undefined {
  const value = payload[key]
  return typeof value === 'string' ? value : undefined
}

function numberField(payload: Record<string, unknown>, key: string): number | undefined {
  const value = payload[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function errorFromPayload(payload: Record<string, unknown>): ErrorObject {
  const code = stringField(payload, 'code') ?? stringField(payload, 'reason')
  const retryable = typeof payload.retryable === 'boolean' ? payload.retryable : undefined
  const error: ErrorObject = {}
  if (code !== undefined) error.code = code
  if (retryable !== undefined) error.retryable = retryable
  const attempt = numberField(payload, 'attempt') ?? numberField(payload, 'attempts')
  if (attempt !== undefined) error.lookupAttempts = attempt
  const maxAttempts = numberField(payload, 'maxAttempts')
  if (maxAttempts !== undefined) error.maxLookupAttempts = maxAttempts
  const nextAt = stringField(payload, 'nextAttemptAt')
  if (nextAt !== undefined) error.nextLookupAt = nextAt
  return error
}

function parseActual(value: unknown): FrameMediaTime | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const row = value as Record<string, unknown>
  if (
    typeof row.pts !== 'number' ||
    typeof row.timeBaseNumerator !== 'number' ||
    typeof row.timeBaseDenominator !== 'number'
  ) {
    return undefined
  }
  return {
    pts: row.pts,
    timeBaseNumerator: row.timeBaseNumerator,
    timeBaseDenominator: row.timeBaseDenominator,
  }
}

const OUTPUT_STRING_KEYS = ['contentType', 'sha256', 'objectVersion', 'sourceObjectVersion'] as const
const OUTPUT_NUMBER_KEYS = ['byteSize', 'width', 'height'] as const

function pickStrings(row: Record<string, unknown>, keys: readonly string[]): Record<string, string> {
  const picked: Record<string, string> = {}
  for (const key of keys) {
    const value = row[key]
    if (typeof value === 'string') picked[key] = value
  }
  return picked
}

function pickNumbers(row: Record<string, unknown>, keys: readonly string[]): Record<string, number> {
  const picked: Record<string, number> = {}
  for (const key of keys) {
    const value = row[key]
    if (typeof value === 'number' && Number.isFinite(value)) picked[key] = value
  }
  return picked
}

function applyOutput(job: FrameJobView, payload: Record<string, unknown>): FrameJobView {
  if (job.output !== null || typeof payload.output !== 'object' || payload.output === null) return job
  if (Array.isArray(payload.output)) return job
  const row = payload.output as Record<string, unknown>
  const parsed: NonNullable<FrameJobView['output']> = {
    ...pickStrings(row, OUTPUT_STRING_KEYS),
    ...pickNumbers(row, OUTPUT_NUMBER_KEYS),
  }
  const actual = parseActual(row.actual)
  if (actual) parsed.actual = actual
  return { ...job, output: parsed }
}

function applyTerminal(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  const status = stringField(event.payload, 'status')
  const nextStatus =
    status === 'succeeded' || status === 'failed' || status === 'cancelled' ? status : job.status
  const progress = nextStatus === 'succeeded' ? 100 : job.progress
  const executionStatus = stringField(event.payload, 'executionStatus') ?? job.executionStatus
  const usageId = stringField(event.payload, 'usageId') ?? job.usageId
  const errorCode = stringField(event.payload, 'errorCode')
  const error: FrameJobErrorInfo =
    nextStatus === 'succeeded'
      ? null
      : errorCode === undefined
        ? job.error
        : { code: errorCode, retryable: false }
  const withFields: FrameJobView = {
    ...job,
    status: nextStatus,
    progress,
    executionStatus,
    usageId,
    error,
    terminalAt: event.createdAt,
  }
  return applyOutput(withFields, event.payload)
}

function applyReview(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  const reason = stringField(event.payload, 'reason')
  const error = errorFromPayload(event.payload)
  if (error.code === undefined && reason !== undefined) error.code = reason
  return { ...job, status: 'awaiting_verification', error }
}

function applyAuthorization(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  const state = stringField(event.payload, 'authorizationState')
  const expiresAt = stringField(event.payload, 'authorizationExpiresAt')
  const source = {
    ...job.source,
    ...(state === undefined ? {} : { authorizationState: state }),
    ...(expiresAt === undefined ? {} : { authorizationExpiresAt: expiresAt }),
  }
  if (state === 'expired') {
    return {
      ...job,
      source,
      status: 'authorization_blocked',
      error: { code: 'AUTHORIZATION_EXPIRED', retryable: false },
    }
  }
  if (event.payload.restored === true && job.status === 'authorization_blocked') {
    return { ...job, source, status: 'ready', error: null }
  }
  return { ...job, source }
}

function applySubmitted(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  const executionId = stringField(event.payload, 'executionId') ?? job.executionId
  const executionStatus =
    stringField(event.payload, 'status') ?? job.executionStatus ?? (executionId ? 'queued' : null)
  return { ...job, status: job.status === 'running' ? 'running' : 'accepted', executionId, executionStatus }
}

function applyFailed(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  return { ...job, status: 'failed', error: errorFromPayload(event.payload), terminalAt: event.createdAt }
}

function applyCancelled(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  return { ...job, status: 'cancelled', terminalAt: event.createdAt }
}

function applyDispatchBlocked(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  return { ...job, status: 'authorization_blocked', error: errorFromPayload(event.payload) }
}

function applyProgress(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  const progress = clampProgress(event.payload.progress, job.progress)
  return { ...job, progress, status: job.status === 'accepted' ? 'running' : job.status }
}

function applyRetryScheduled(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  const error = errorFromPayload(event.payload)
  const keepStatus = job.status === 'accepted' || job.status === 'running'
  return { ...job, status: keepStatus ? job.status : 'rate_limited', error }
}

function applyRetryExhausted(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  return { ...job, status: 'rate_limited', error: { ...errorFromPayload(event.payload), retryable: false } }
}

const EVENT_HANDLERS: Readonly<Record<string, (job: FrameJobView, event: FrameJobEvent) => FrameJobView>> = {
  'task.terminal': applyTerminal,
  'task.failed': applyFailed,
  'task.cancelled': applyCancelled,
  'task.dispatch_blocked': applyDispatchBlocked,
  'task.review_required': applyReview,
  'task.submitted': applySubmitted,
  'task.lookup_found': applySubmitted,
  'task.progress': applyProgress,
  'task.retry_scheduled': applyRetryScheduled,
  'task.retry_exhausted': applyRetryExhausted,
  'task.authorization_updated': applyAuthorization,
}

function applyEventType(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  return EVENT_HANDLERS[event.type]?.(job, event) ?? job
}

export function applyFrameEvent(job: FrameJobView, event: FrameJobEvent): FrameJobView {
  if (isTerminalStatus(job.status)) return job
  const progress = clampProgress(event.payload.progress, job.progress)
  const withProgress: FrameJobView = progress === job.progress ? job : { ...job, progress }
  const updated = applyEventType(withProgress, event)
  if (isTerminalStatus(updated.status))
    return { ...updated, terminalAt: updated.terminalAt ?? event.createdAt }
  return updated
}

export function mergeEvents(
  existing: readonly FrameJobEvent[],
  incoming: readonly FrameJobEvent[],
): { events: FrameJobEvent[]; added: FrameJobEvent[]; lastSeq: number } {
  const seen = new Set(existing.map((event) => event.seq))
  const added: FrameJobEvent[] = []
  for (const event of incoming) {
    if (seen.has(event.seq)) continue
    seen.add(event.seq)
    added.push(event)
  }
  added.sort((left, right) => left.seq - right.seq)
  const events = [...existing, ...added].sort((left, right) => left.seq - right.seq)
  return { events, added, lastSeq: events.at(-1)?.seq ?? 0 }
}

export function reduceFrameEvents(
  current: FrameEventStreamState,
  incoming: readonly FrameJobEvent[],
): FrameEventStreamState {
  const merged = mergeEvents(current.events, incoming)
  let job = current.job
  for (const event of merged.added) job = applyFrameEvent(job, event)
  return { job, events: merged.events, lastSeq: merged.lastSeq, added: merged.added }
}

export function parseSseFrames(buffer: string): { frames: SseFrame[]; rest: string } {
  const normalized = buffer.replaceAll('\r\n', '\n')
  const blocks = normalized.split('\n\n')
  const rest = blocks.pop() ?? ''
  const frames: SseFrame[] = []
  for (const block of blocks) {
    const frame = parseSseFrame(block)
    if (frame) frames.push(frame)
  }
  return { frames, rest }
}

type MutableSseFrame = {
  id?: string
  event?: string
  data: string[]
}

function applySseLine(line: string, frame: MutableSseFrame): void {
  if (line.startsWith('id:')) {
    frame.id = line.slice(3).trim()
  } else if (line.startsWith('event:')) {
    frame.event = line.slice(6).trim()
  } else if (line.startsWith('data:')) {
    frame.data.push(line.slice(5).trim())
  }
}

function parseSseFrame(block: string): SseFrame | undefined {
  const frame: MutableSseFrame = { data: [] }
  for (const line of block.split('\n')) applySseLine(line, frame)
  if (frame.id === undefined && frame.event === undefined && frame.data.length === 0) return undefined
  return {
    ...(frame.id === undefined ? {} : { id: frame.id }),
    ...(frame.event === undefined ? {} : { event: frame.event }),
    ...(frame.data.length === 0 ? {} : { data: frame.data.join('\n') }),
  }
}

export function streamAfterQuery(lastSeq: number): string {
  return lastSeq > 0 ? `?after=${lastSeq}` : ''
}

export function streamHeaders(lastSeq: number): Record<string, string> {
  return {
    Accept: 'text/event-stream',
    ...(lastSeq > 0 ? { 'Last-Event-ID': String(lastSeq) } : {}),
  }
}
