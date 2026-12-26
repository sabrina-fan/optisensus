import {
  MP003_CONTRACT,
  MP003_PATHS,
  MP003_V3_CONTRACT,
  MP003_V3_PATHS,
  type FrameRequestV2,
  type JobRequestV3,
  type LookupOutcome,
  type LookupOutcomeV3,
  type LookupRequestV2,
  type LookupRequestV3,
  type MediaTransferSpecV3,
  type PlatformContext,
  type ProbeRequestV3,
  type RenewRequestV3,
} from './mp-003-contract.ts'
import {
  cancelOutcomeOf,
  eventsOutcomeOf,
  getExecutionOutcomeOf,
  isTimeout,
  legacyGetOutcomeOf,
  legacyLookupOutcomeOf,
  legacySubmitOutcomeOf,
  getExecutionV3OutcomeOf,
  lookupOutcomeOf,
  lookupOutcomeV3Of,
  probeOutcomeOf,
  probeOutcomeV3Of,
  renewOutcomeOf,
  submitOutcomeOf,
  traceHeadersOf,
  usageDetailOutcomeOf,
  usageOutcomeOf,
  type CancelOutcome,
  type EventsOutcome,
  type GetOutcome,
  type GetOutcomeV3,
  type LegacyExecutionV1,
  type LegacyFrameRequestV1,
  type LegacyLookupOutcome,
  type LegacyLookupRequest,
  type MediaCaller,
  type ParsedResponse,
  type ProbeOutcome,
  type ProbeOutcomeV3,
  type RenewOutcome,
  type SubmitOutcome,
  type UsageDetailOutcome,
  type UsageOutcome,
} from './mp-003-client-support.ts'

export type {
  CancelOutcome,
  EventsOutcome,
  GetOutcome,
  GetOutcomeV3,
  LegacyExecutionV1,
  LegacyFrameRequestV1,
  LegacyLookupOutcome,
  LegacyLookupRequest,
  MediaCaller,
  ProbeOutcome,
  ProbeOutcomeV3,
  RenewOutcome,
  SubmitOutcome,
  UsageDetailOutcome,
  UsageOutcome,
} from './mp-003-client-support.ts'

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

type SendRequest = {
  readonly method: 'GET' | 'POST'
  readonly path: string
  readonly body?: unknown
  readonly caller?: MediaCaller | undefined
  readonly tenantId?: string | undefined
  readonly signal?: AbortSignal | undefined
  readonly timeoutMs?: number | undefined
}

function unavailableError(): { kind: 'error'; status: null; code: 'UNAVAILABLE'; retryable: true } {
  return { kind: 'error', status: null, code: 'UNAVAILABLE', retryable: true }
}

function ambiguousSubmit(error: unknown): SubmitOutcome {
  return { kind: 'ambiguous', reason: isTimeout(error) ? 'timeout' : 'unavailable' }
}

function contextTraceId(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined
  const context = (body as { context?: unknown }).context
  if (typeof context !== 'object' || context === null || Array.isArray(context)) return undefined
  const traceId = (context as { traceId?: unknown }).traceId
  return typeof traceId === 'string' && traceId.length > 0 ? traceId : undefined
}

export class PlatformMediaClient {
  readonly #options: MediaClientOptions
  readonly #fetch: typeof fetch

  constructor(options: MediaClientOptions) {
    this.#options = options
    this.#fetch = options.fetch ?? globalThis.fetch
  }

  async #request(input: SendRequest): Promise<ParsedResponse> {
    const { method, path, body, caller, tenantId, signal, timeoutMs } = input
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${await this.#options.authorization()}`,
    }
    if (caller !== undefined && tenantId !== undefined) {
      Object.assign(headers, traceHeadersOf(caller, tenantId))
    } else {
      const traceId = contextTraceId(body)
      if (traceId !== undefined) headers['X-Trace-Id'] = traceId
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const timeout = AbortSignal.timeout(timeoutMs ?? this.#options.timeoutMs)
    const requestSignal = signal === undefined ? timeout : AbortSignal.any([timeout, signal])
    const response = await this.#fetch(`${this.#options.baseUrl}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: requestSignal,
    })
    const text = await response.text()
    return {
      status: response.status,
      body: parseBody(text),
      text,
      contentType: response.headers.get('content-type') ?? '',
    }
  }

  async #send(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    caller?: MediaCaller,
    tenantId?: string,
  ): Promise<ParsedResponse> {
    return this.#request({ method, path, body, caller, tenantId })
  }

  async submit(request: FrameRequestV2): Promise<SubmitOutcome> {
    try {
      return submitOutcomeOf(await this.#send('POST', MP003_PATHS.submit, request))
    } catch (error) {
      return ambiguousSubmit(error)
    }
  }

  async lookupExecution(request: LookupRequestV2): Promise<LookupOutcome> {
    return this.lookup(request)
  }

  async lookup(request: LookupRequestV2): Promise<LookupOutcome> {
    try {
      return lookupOutcomeOf(await this.#send('POST', MP003_PATHS.lookup, request))
    } catch {
      return { kind: 'unknown', mayAutoResubmit: false }
    }
  }

  async getExecution(id: string, caller: MediaCaller, tenantId: string): Promise<GetOutcome> {
    try {
      const response = await this.#send('GET', MP003_PATHS.execution(id), undefined, caller, tenantId)
      return getExecutionOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async cancelExecution(id: string, caller: MediaCaller, tenantId: string): Promise<CancelOutcome> {
    try {
      const response = await this.#send('POST', MP003_PATHS.cancel(id), {}, caller, tenantId)
      return cancelOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async listEvents(id: string, after: number, caller: MediaCaller, tenantId: string): Promise<EventsOutcome> {
    try {
      const response = await this.#send('GET', MP003_PATHS.events(id, after), undefined, caller, tenantId)
      return eventsOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async renewExecution(
    id: string,
    input: {
      readonly transfer: FrameRequestV2['transfer']
      readonly context: FrameRequestV2['context']
    },
    caller: MediaCaller,
    tenantId: string,
  ): Promise<RenewOutcome> {
    const body = {
      contractVersion: MP003_CONTRACT.version,
      context: input.context,
      transfer: input.transfer,
    }
    try {
      return renewOutcomeOf(await this.#send('POST', MP003_PATHS.renew(id), body, caller, tenantId))
    } catch {
      return unavailableError()
    }
  }

  async probeMedia(request: {
    readonly contractVersion: '0.2.0'
    readonly context: FrameRequestV2['context']
    readonly assetVersionId: string
    readonly source: FrameRequestV2['transfer']['readGrants'][0]
  }): Promise<ProbeOutcome> {
    try {
      return probeOutcomeOf(await this.#send('POST', MP003_PATHS.probe, request))
    } catch {
      return unavailableError()
    }
  }

  async submitJob(request: JobRequestV3): Promise<SubmitOutcome> {
    try {
      return submitOutcomeOf(await this.#send('POST', MP003_V3_PATHS.submit, request))
    } catch (error) {
      return ambiguousSubmit(error)
    }
  }

  async lookupJob(request: LookupRequestV3): Promise<LookupOutcomeV3> {
    try {
      return lookupOutcomeV3Of(await this.#send('POST', MP003_V3_PATHS.lookup, request))
    } catch {
      return { kind: 'unknown', mayAutoResubmit: false }
    }
  }

  async getExecutionV3(id: string, caller: MediaCaller, tenantId: string): Promise<GetOutcomeV3> {
    try {
      const response = await this.#send('GET', MP003_V3_PATHS.execution(id), undefined, caller, tenantId)
      return getExecutionV3OutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async cancelExecutionV3(id: string, caller: MediaCaller, tenantId: string): Promise<CancelOutcome> {
    try {
      const response = await this.#send('POST', MP003_V3_PATHS.cancel(id), {}, caller, tenantId)
      return cancelOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async renewExecutionV3(
    id: string,
    input: { readonly transfer: MediaTransferSpecV3; readonly context: PlatformContext },
    caller: MediaCaller,
    tenantId: string,
  ): Promise<RenewOutcome> {
    const body: RenewRequestV3 = {
      contractVersion: MP003_V3_CONTRACT.version,
      context: input.context,
      transfer: input.transfer,
    }
    try {
      return renewOutcomeOf(await this.#send('POST', MP003_V3_PATHS.renew(id), body, caller, tenantId))
    } catch {
      return unavailableError()
    }
  }

  async probeMediaV3(request: ProbeRequestV3, options: ProbeMediaV3Options = {}): Promise<ProbeOutcomeV3> {
    try {
      const response = await this.#request({
        method: 'POST',
        path: MP003_V3_PATHS.probe,
        body: request,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
      })
      return probeOutcomeV3Of(response)
    } catch (error) {
      if (options.signal?.aborted) {
        return { kind: 'error', status: null, code: 'CANCELLED', retryable: false }
      }
      if (isTimeout(error)) return { kind: 'error', status: null, code: 'TIMEOUT', retryable: true }
      return unavailableError()
    }
  }

  async getUsageV3(usageId: string, caller: MediaCaller, tenantId: string): Promise<UsageOutcome> {
    try {
      const response = await this.#send('GET', MP003_V3_PATHS.usage(usageId), undefined, caller, tenantId)
      return usageOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async submitFrameV1(request: LegacyFrameRequestV1): Promise<SubmitOutcome> {
    try {
      return legacySubmitOutcomeOf(await this.#send('POST', MP003_PATHS.submitV1, request))
    } catch (error) {
      return ambiguousSubmit(error)
    }
  }

  async lookupV1(request: LegacyLookupRequest): Promise<LegacyLookupOutcome> {
    try {
      return legacyLookupOutcomeOf(await this.#send('POST', MP003_PATHS.lookupV1, request))
    } catch {
      return { kind: 'unknown' }
    }
  }

  async getExecutionV1(
    id: string,
    caller: MediaCaller,
    tenantId: string,
  ): Promise<LegacyExecutionV1 | GetOutcome> {
    try {
      const response = await this.#send('GET', MP003_PATHS.executionV1(id), undefined, caller, tenantId)
      return legacyGetOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async getUsage(usageId: string, caller: MediaCaller, tenantId: string): Promise<UsageOutcome> {
    try {
      const response = await this.#send('GET', MP003_PATHS.usage(usageId), undefined, caller, tenantId)
      return usageOutcomeOf(response)
    } catch {
      return unavailableError()
    }
  }

  async getUsageDetail(usageId: string, caller: MediaCaller, tenantId: string): Promise<UsageDetailOutcome> {
    try {
      const path = `${MP003_PATHS.usage(usageId)}/detail`
      return usageDetailOutcomeOf(await this.#send('GET', path, undefined, caller, tenantId))
    } catch {
      return unavailableError()
    }
  }
}

function parseBody(text: string): unknown {
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}
