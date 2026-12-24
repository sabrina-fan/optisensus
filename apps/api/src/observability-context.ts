import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'

export type TraceContext = {
  traceId: string
  userId?: string
  workspaceId?: string
  ownerNamespace?: string
  workbench?: string
  projectId?: string
  httpStatus?: number
  errorCode?: string
}

type RequestTrace = {
  readonly traceId: string
  readonly startedAt: number
}

const traceStorage = new AsyncLocalStorage<TraceContext>()
const requestTraces = new WeakMap<object, RequestTrace>()
const TRACE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u

function normalizeTraceId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (!TRACE_ID_PATTERN.test(value)) return undefined
  return value
}

export function ensureRequestTrace(request: object, rawHeader?: unknown): RequestTrace {
  const existing = requestTraces.get(request)
  if (existing) return existing
  const traceId = normalizeTraceId(rawHeader) ?? randomUUID()
  const state: RequestTrace = { traceId, startedAt: Date.now() }
  requestTraces.set(request, state)
  return state
}

export function requestTraceOf(request: object): RequestTrace | undefined {
  return requestTraces.get(request)
}

export function traceIdOfRequest(request: object): string {
  const existing = requestTraces.get(request)
  if (existing) return existing.traceId
  const headers = (request as { headers?: Record<string, unknown> }).headers
  return ensureRequestTrace(request, headers?.['x-trace-id']).traceId
}

export function currentTraceId(): string | undefined {
  return traceStorage.getStore()?.traceId
}

export function noteTrace(fields: Partial<Omit<TraceContext, 'traceId'>>): void {
  const store = traceStorage.getStore()
  if (!store) return
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) (store as Record<string, unknown>)[key] = value
  }
}

export function runWithTrace<T>(context: TraceContext, action: () => T): T {
  return traceStorage.run(context, action)
}

export function withRequestTrace<T>(request: object, action: () => T): T {
  const { traceId } = ensureRequestTrace(request)
  const current = traceStorage.getStore()
  if (current?.traceId === traceId) return action()
  return traceStorage.run({ traceId }, action)
}
