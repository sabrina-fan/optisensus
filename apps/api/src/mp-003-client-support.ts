import { FEE_UNIT, validLegacyFee } from './budget-cny.ts'
import {
  parseExecutionV2,
  parseExecutionV3,
  parseExecutionV31,
  type LookupOutcome,
  type LookupOutcomeV3,
  type LookupOutcomeV31,
  type PlatformEvent,
  type ProbeResultV3,
} from './mp-003-contract.ts'
import type {
  CancelOutcome,
  EventsOutcome,
  GetOutcome,
  GetOutcomeV3,
  GetOutcomeV31,
  LegacyExecutionV1,
  LegacyLookupOutcome,
  MediaCaller,
  ParsedResponse,
  ProbeOutcome,
  ProbeOutcomeV3,
  ProbeResult,
  RenewOutcome,
  SubmitOutcome,
  UsageDetail,
  UsageDetailOutcome,
  UsageOutcome,
  UsageTotal,
} from './mp-003-client-types.ts'

export type {
  CancelOutcome,
  EventsOutcome,
  GetOutcome,
  GetOutcomeV3,
  GetOutcomeV31,
  LegacyExecutionV1,
  LegacyFrameRequestV1,
  LegacyLookupOutcome,
  LegacyLookupRequest,
  MediaCaller,
  ParsedResponse,
  ProbeOutcome,
  ProbeOutcomeV3,
  RenewOutcome,
  SubmitOutcome,
  UsageDetail,
  UsageDetailOutcome,
  UsageOutcome,
} from './mp-003-client-types.ts'

type ProblemBody = { readonly code: string; readonly retryable: boolean; readonly traceId?: string }
type ErrorFields = { readonly status: number; readonly code: string; readonly retryable: boolean }

export type MediaClientOptions = {
  readonly baseUrl: string
  readonly timeoutMs: number
  readonly authorization: () => string | Promise<string>
  readonly fetch?: typeof fetch
}

export type ProbeMediaV3Options = {
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

export type SendRequest = {
  readonly method: 'GET' | 'POST'
  readonly path: string
  readonly body?: unknown
  readonly caller?: MediaCaller | undefined
  readonly tenantId?: string | undefined
  readonly signal?: AbortSignal | undefined
  readonly timeoutMs?: number | undefined
}

export function unavailableError(): {
  readonly kind: 'error'
  readonly status: null
  readonly code: 'UNAVAILABLE'
  readonly retryable: true
} {
  return { kind: 'error', status: null, code: 'UNAVAILABLE', retryable: true }
}

export function ambiguousSubmit(error: unknown): SubmitOutcome {
  return { kind: 'ambiguous', reason: isTimeout(error) ? 'timeout' : 'unavailable' }
}

export function contextTraceId(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined
  const context = body.context
  if (!isRecord(context)) return undefined
  return typeof context.traceId === 'string' && context.traceId.length > 0 ? context.traceId : undefined
}

export function parseBody(text: string): unknown {
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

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

export function lookupOutcomeV3Of(response: ParsedResponse): LookupOutcomeV3 {
  if (response.status === 204) {
    return { kind: 'authoritative-not-accepted', status: 204, mayAutoResubmit: true }
  }
  if (response.status === 404) return { kind: 'not-found', status: 404, mayAutoResubmit: false }
  if (response.status === 200) {
    const execution = parseExecutionV3(response.body)
    if (execution === undefined) return { kind: 'invalid', mayAutoResubmit: false }
    return { kind: 'found', execution }
  }
  return response.status >= 500
    ? { kind: 'unknown', mayAutoResubmit: false }
    : { kind: 'invalid', mayAutoResubmit: false }
}

export function lookupOutcomeV31Of(response: ParsedResponse): LookupOutcomeV31 {
  if (response.status === 204) {
    return { kind: 'authoritative-not-accepted', status: 204, mayAutoResubmit: true }
  }
  if (response.status === 404) return { kind: 'not-found', status: 404, mayAutoResubmit: false }
  if (response.status === 200) {
    const execution = parseExecutionV31(response.body)
    if (execution === undefined) return { kind: 'invalid', mayAutoResubmit: false }
    return { kind: 'found', execution }
  }
  return response.status >= 500
    ? { kind: 'unknown', mayAutoResubmit: false }
    : { kind: 'invalid', mayAutoResubmit: false }
}

export function getExecutionV3OutcomeOf(response: ParsedResponse): GetOutcomeV3 {
  if (response.status === 200) {
    const execution = parseExecutionV3(response.body)
    if (execution !== undefined) return { kind: 'found', execution }
    return { kind: 'error', status: 502, code: 'PLATFORM_RESPONSE_INVALID', retryable: false }
  }
  if (response.status === 404) return { kind: 'not_found' }
  return { kind: 'error', ...errorFields(response) }
}

export function getExecutionV31OutcomeOf(response: ParsedResponse): GetOutcomeV31 {
  if (response.status === 200) {
    const execution = parseExecutionV31(response.body)
    if (execution !== undefined) return { kind: 'found', execution }
    return { kind: 'error', status: 502, code: 'PLATFORM_RESPONSE_INVALID', retryable: false }
  }
  if (response.status === 404) return { kind: 'not_found' }
  return { kind: 'error', ...errorFields(response) }
}

function probeBodyV3Of(body: unknown): ProbeResultV3 | undefined {
  if (!isRecord(body)) return undefined
  if (typeof body.assetVersionId !== 'string' || typeof body.sourceObjectVersion !== 'string')
    return undefined
  if (typeof body.durationPts !== 'number' || typeof body.timeBaseDenominator !== 'number') return undefined
  if (typeof body.endConfirmed !== 'boolean') return undefined
  return body as unknown as ProbeResultV3
}

export function probeOutcomeV3Of(response: ParsedResponse): ProbeOutcomeV3 {
  if (response.status === 200) {
    const value = probeBodyV3Of(response.body)
    if (value !== undefined) return { kind: 'found', value }
  }
  return { kind: 'error', ...errorFields(response) }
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
  return nonNegativeQuantityOf(value)
}

function usageTotalOf(value: unknown): UsageTotal | undefined {
  if (!isRecord(value) || typeof value.unit !== 'string') return undefined
  if (value.unit === FEE_UNIT && !validLegacyFee(value)) return undefined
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
    if (total.unit === FEE_UNIT && totals.some((item) => item.unit === total.unit)) return undefined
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
