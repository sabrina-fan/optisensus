import { shortError } from './redact.mts'
import type { BaseProbe, HttpProbe } from './types.mts'

export const SYNTHETIC_TRACE_ID = '11111111-1111-4111-8111-111111111111'
const BODY_KEYS = [
  'status',
  'service',
  'version',
  'commit',
  'releaseId',
  'dirty',
  'builtAt',
  'workerReady',
  'traceId',
  'code',
  'message',
] as const

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null
}

function sanitizeBody(value: unknown): JsonRecord | null {
  const record = asRecord(value)
  if (record === null) return null
  const out: JsonRecord = {}
  for (const key of BODY_KEYS) {
    const item = record[key]
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || item === null) {
      out[key] = typeof item === 'string' ? item.slice(0, 240) : item
    }
  }
  return out
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<HttpProbe> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const text = await response.text()
    if (text.length > 65_536) {
      return { status: response.status, body: null, error: 'RESPONSE_TOO_LARGE' }
    }
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text) as unknown
    } catch {
      parsed = null
    }
    return { status: response.status, body: sanitizeBody(parsed), error: null }
  } catch (error) {
    return { status: 0, body: null, error: shortError(error) }
  }
}

function emptyProbe(): BaseProbe {
  return {
    attempted: false,
    baseUrlHost: null,
    traceId: SYNTHETIC_TRACE_ID,
    health: null,
    version: null,
    ready: null,
    identityProbe: null,
  }
}

export async function probePlatformBase(baseUrl: string | null): Promise<BaseProbe> {
  if (baseUrl === null) return emptyProbe()
  let host: string
  try {
    host = new URL(baseUrl).hostname
  } catch {
    return emptyProbe()
  }
  const root = baseUrl.replace(/\/+$/u, '')
  const health = await getJson(`${root}/health`)
  const version = await getJson(`${root}/version`)
  const ready = await getJson(`${root}/ready`, { 'x-trace-id': SYNTHETIC_TRACE_ID })
  const identityProbe = await getJson(`${root}/v1/identity/probe`, { 'x-trace-id': SYNTHETIC_TRACE_ID })
  return {
    attempted: true,
    baseUrlHost: host,
    traceId: SYNTHETIC_TRACE_ID,
    health,
    version,
    ready,
    identityProbe,
  }
}
