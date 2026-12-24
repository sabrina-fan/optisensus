import {
  parseExecutionV2,
  type ExecutionV2,
  type FrameRequestV2,
  type LookupOutcome,
  type PlatformContext,
  type PlatformEvent,
} from './mp-003-contract.ts'

export type MediaCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
  readonly traceId: string
}

export type SubmitOutcome =
  | { readonly kind: 'accepted'; readonly executionId: string }
  | { readonly kind: 'conflict'; readonly code: string }
  | { readonly kind: 'rate_limited'; readonly code: 'RATE_LIMITED'; readonly retryable: true }
  | { readonly kind: 'rejected'; readonly status: number; readonly code: string; readonly retryable: boolean }
  | { readonly kind: 'ambiguous'; readonly reason: 'timeout' | 'unavailable' | 'invalid-response' }

export type GetOutcome =
  | { readonly kind: 'found'; readonly execution: ExecutionV2 }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type EventsOutcome =
  | { readonly kind: 'events'; readonly events: readonly PlatformEvent[] }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type CancelOutcome =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type RenewOutcome =
  | { readonly kind: 'renewed'; readonly authorizationExpiresAt: string }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type UsageOutcome =
  | {
      readonly kind: 'found'
      readonly usage: {
        readonly usageId: string
        readonly executionId: string
        readonly assetVersionId: string
        readonly state: string
        readonly quantity: number
      }
    }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

type UsageTotal = {
  readonly unit: string
  readonly measured: number | null
  readonly estimated: number | null
  readonly unknownCount: number
}

export type UsageDetail = {
  readonly usageId: string
  readonly executionId: string
  readonly assetVersionId: string
  readonly state: string
  readonly quantity: number
  readonly totals: readonly UsageTotal[]
}

export type UsageDetailOutcome =
  | { readonly kind: 'found'; readonly detail: UsageDetail }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type LegacyLookupRequest = {
  readonly contractVersion: '0.1.0'
  readonly context: PlatformContext
  readonly idempotencyKey: string
}
type LegacyReadGrantV1 = {
  readonly role: string
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
}
export type LegacyFrameRequestV1 = {
  readonly contractVersion: '0.1.0'
  readonly context: PlatformContext
  readonly idempotencyKey: string
  readonly assetVersionId: string
  readonly transfer: {
    readonly readGrants: readonly [LegacyReadGrantV1]
    readonly writeGrant: FrameRequestV2['transfer']['writeGrant']
  }
  readonly mode: 'timestamp' | 'tail'
  readonly timeMs?: number
}
export type LegacyExecutionV1 = {
  readonly executionId: string
  readonly status: string
  readonly progress: number
  readonly output?: { readonly byteSize: number; readonly sha256: string; readonly contentType: string }
  readonly error?: { readonly code: string; readonly traceId: string; readonly retryable: boolean }
}
export type LegacyLookupOutcome =
  | { readonly kind: 'found'; readonly execution: LegacyExecutionV1 }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'unknown' }

type ProbeResult = {
  readonly assetVersionId: string
  readonly sourceObjectVersion: string
  readonly width: number
  readonly height: number
  readonly firstPts: number
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
}

export type ProbeOutcome =
  | { readonly kind: 'found'; readonly value: ProbeResult }
  | {
      readonly kind: 'error'
      readonly status: number | null
      readonly code: string
      readonly retryable: boolean
    }

export type ParsedResponse = {
  readonly status: number
  readonly body: unknown
  readonly text: string
  readonly contentType: string
}

type ProblemBody = { readonly code: string; readonly retryable: boolean; readonly traceId?: string }
type ErrorFields = { readonly status: number; readonly code: string; readonly retryable: boolean }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function problemOf(body: unknown): ProblemBody | undefined {
  if (!isRecord(body) || typeof body.code !== 'string' || typeof body.retryable !== 'boolean') {
    return undefined
  }
  return {
    code: body.code,
    retryable: body.retryable,
    ...(typeof body.traceId === 'string' ? { traceId: body.traceId } : {}),
  }
}

export function traceHeadersOf(caller: MediaCaller, tenantId: string): Record<string, string> {
  return {
    'X-Tenant-Id': tenantId,
    'X-Namespace': caller.ownerNamespace,
    'X-Actor-Id': caller.actorId,
    'X-Trace-Id': caller.traceId,
  }
}

function validEvent(raw: unknown): raw is Record<string, unknown> {
  if (!isRecord(raw)) return false
  if (typeof raw.seq !== 'number' || typeof raw.type !== 'string') return false
  return typeof raw.createdAt === 'string'
}

function parseEvents(value: unknown): PlatformEvent[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.events)) return undefined
  const events: PlatformEvent[] = []
  for (const raw of value.events) {
    if (!validEvent(raw)) return undefined
    events.push({
      seq: raw.seq as number,
      type: raw.type as string,
      attemptId: typeof raw.attemptId === 'string' ? raw.attemptId : null,
      payload: isRecord(raw.payload) ? raw.payload : {},
      createdAt: raw.createdAt as string,
    })
  }
  return events
}

export function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

function errorFields(response: ParsedResponse): ErrorFields {
  const problem = problemOf(response.body)
  return {
    status: response.status,
    code: problem?.code ?? 'UNAVAILABLE',
    retryable: problem?.retryable ?? response.status >= 500,
  }
}

function acceptedExecutionId(body: unknown, requireNonEmpty: boolean): string | undefined {
  if (!isRecord(body) || typeof body.executionId !== 'string') return undefined
  if (requireNonEmpty && body.executionId.length === 0) return undefined
  return body.executionId
}

function submitProblemOutcome(response: ParsedResponse, problem: ProblemBody | undefined): SubmitOutcome {
  if (response.status === 409) return { kind: 'conflict', code: problem?.code ?? 'IDEMPOTENCY_CONFLICT' }
  if (response.status === 429) return { kind: 'rate_limited', code: 'RATE_LIMITED', retryable: true }
  if (response.status >= 500 || problem === undefined) {
    return { kind: 'ambiguous', reason: 'unavailable' }
  }
  return { kind: 'rejected', status: response.status, code: problem.code, retryable: problem.retryable }
}

export function submitOutcomeOf(response: ParsedResponse): SubmitOutcome {
  if (response.status === 202) {
    const executionId = acceptedExecutionId(response.body, true)
    if (executionId !== undefined) return { kind: 'accepted', executionId }
    return { kind: 'ambiguous', reason: 'invalid-response' }
  }
  return submitProblemOutcome(response, problemOf(response.body))
}

export function legacySubmitOutcomeOf(response: ParsedResponse): SubmitOutcome {
  if (response.status === 202) {
    const executionId = acceptedExecutionId(response.body, false)
    if (executionId !== undefined) return { kind: 'accepted', executionId }
  }
  return submitProblemOutcome(response, problemOf(response.body))
}

export function lookupOutcomeOf(response: ParsedResponse): LookupOutcome {
  if (response.status === 204) {
    return { kind: 'authoritative-not-accepted', status: 204, mayAutoResubmit: true }
  }
  if (response.status === 404) return { kind: 'not-found', status: 404, mayAutoResubmit: false }
  if (response.status === 200) {
    const execution = parseExecutionV2(response.body)
    if (execution === undefined) return { kind: 'invalid', mayAutoResubmit: false }
    return { kind: 'found', execution }
  }
  return response.status >= 500
    ? { kind: 'unknown', mayAutoResubmit: false }
    : { kind: 'invalid', mayAutoResubmit: false }
}

export function getExecutionOutcomeOf(response: ParsedResponse): GetOutcome {
  if (response.status === 200) {
    const execution = parseExecutionV2(response.body)
    if (execution !== undefined) return { kind: 'found', execution }
    return { kind: 'error', status: 502, code: 'PLATFORM_RESPONSE_INVALID', retryable: false }
  }
  if (response.status === 404) return { kind: 'not_found' }
  return { kind: 'error', ...errorFields(response) }
}

export function cancelOutcomeOf(response: ParsedResponse): CancelOutcome {
  if (response.status === 202) return { kind: 'accepted' }
  if (response.status === 404) return { kind: 'not_found' }
  return { kind: 'error', ...errorFields(response) }
}

export function eventsOutcomeOf(response: ParsedResponse): EventsOutcome {
  if (response.status === 200) {
    const events = parseEvents(response.body)
    if (events !== undefined) return { kind: 'events', events }
    return { kind: 'error', status: 502, code: 'PLATFORM_RESPONSE_INVALID', retryable: false }
  }
  return { kind: 'error', ...errorFields(response) }
}

function renewedExpiresAtOf(body: unknown): string | undefined {
  if (!isRecord(body) || typeof body.authorizationExpiresAt !== 'string') return undefined
  return body.authorizationExpiresAt
}

export function renewOutcomeOf(response: ParsedResponse): RenewOutcome {
  if (response.status === 200) {
    const authorizationExpiresAt = renewedExpiresAtOf(response.body)
    if (authorizationExpiresAt !== undefined) return { kind: 'renewed', authorizationExpiresAt }
  }
  return { kind: 'error', ...errorFields(response) }
}

function probeBodyOf(body: unknown): ProbeResult | undefined {
  if (!isRecord(body)) return undefined
  if (typeof body.assetVersionId !== 'string' || typeof body.sourceObjectVersion !== 'string') {
    return undefined
  }
  if (typeof body.timeBaseDenominator !== 'number') return undefined
  return body as unknown as ProbeResult
}

export function probeOutcomeOf(response: ParsedResponse): ProbeOutcome {
  if (response.status === 200) {
    const value = probeBodyOf(response.body)
    if (value !== undefined) return { kind: 'found', value }
  }
  return { kind: 'error', ...errorFields(response) }
}

function legacyExecutionOf(body: unknown): LegacyExecutionV1 | undefined {
  if (!isRecord(body) || typeof body.executionId !== 'string') return undefined
  return body as unknown as LegacyExecutionV1
}

export function legacyLookupOutcomeOf(response: ParsedResponse): LegacyLookupOutcome {
  if (response.status === 404) return { kind: 'not_found' }
  if (response.status === 200) {
    const execution = legacyExecutionOf(response.body)
    if (execution !== undefined) return { kind: 'found', execution }
  }
  return { kind: 'unknown' }
}

export function legacyGetOutcomeOf(response: ParsedResponse): LegacyExecutionV1 | GetOutcome {
  if (response.status === 200) {
    const execution = legacyExecutionOf(response.body)
    if (execution !== undefined) return execution
  }
  if (response.status === 404) return { kind: 'not_found' }
  return {
    kind: 'error',
    status: response.status,
    code: 'UNAVAILABLE',
    retryable: response.status >= 500,
  }
}

type UsageCore = {
  usageId: string
  executionId: string
  assetVersionId: string
  state: string
}

function usageCoreOf(body: Record<string, unknown>): UsageCore | undefined {
  if (typeof body.usageId !== 'string' || typeof body.executionId !== 'string') return undefined
  if (typeof body.assetVersionId !== 'string' || typeof body.state !== 'string') return undefined
  return {
    usageId: body.usageId,
    executionId: body.executionId,
    assetVersionId: body.assetVersionId,
    state: body.state,
  }
}

function usageBodyOf(body: unknown): Extract<UsageOutcome, { kind: 'found' }>['usage'] | undefined {
  if (!isRecord(body)) return undefined
  const core = usageCoreOf(body)
  if (core === undefined || typeof body.quantity !== 'number') return undefined
  return { ...core, quantity: body.quantity }
}

export function usageOutcomeOf(response: ParsedResponse): UsageOutcome {
  if (response.status === 200) {
    const usage = usageBodyOf(response.body)
    if (usage !== undefined) return { kind: 'found', usage }
  }
  return { kind: 'error', ...errorFields(response) }
}

function nonNegativeNumberOrNull(value: unknown): number | null | undefined {
  if (value === null) return null
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  return undefined
}

function usageTotalOf(value: unknown): UsageTotal | undefined {
  if (!isRecord(value) || typeof value.unit !== 'string') return undefined
  const measured = nonNegativeNumberOrNull(value.measured)
  const estimated = nonNegativeNumberOrNull(value.estimated)
  if (measured === undefined || estimated === undefined) return undefined
  const unknownCount = value.unknownCount
  if (typeof unknownCount !== 'number' || !Number.isInteger(unknownCount) || unknownCount < 0) {
    return undefined
  }
  return { unit: value.unit, measured, estimated, unknownCount }
}

function nonNegativeQuantityOf(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined
  return value
}

function totalsOf(value: unknown): UsageTotal[] | undefined {
  if (!Array.isArray(value)) return undefined
  const totals: UsageTotal[] = []
  for (const raw of value) {
    const total = usageTotalOf(raw)
    if (total === undefined) return undefined
    totals.push(total)
  }
  return totals
}

function usageDetailBodyOf(body: unknown): UsageDetail | undefined {
  if (!isRecord(body)) return undefined
  const core = usageCoreOf(body)
  const quantity = nonNegativeQuantityOf(body.quantity)
  const totals = totalsOf(body.totals)
  if (core === undefined || quantity === undefined || totals === undefined) return undefined
  return { ...core, quantity, totals }
}

export function usageDetailOutcomeOf(response: ParsedResponse): UsageDetailOutcome {
  if (response.status === 200) {
    const detail = usageDetailBodyOf(response.body)
    if (detail !== undefined) return { kind: 'found', detail }
  }
  return { kind: 'error', ...errorFields(response) }
}
