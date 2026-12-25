import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type JsonRecord = Record<string, unknown>

export type CapturedRequest = {
  method: string
  path: string
  search: string
  authorization: string | undefined
  body: unknown
  text: string
}

export type RecordedScore = {
  id: string
  traceId: string
  observationId?: string
  name: string
  value: unknown
  dataType: string
  comment?: string
  metadata?: Record<string, unknown>
}

export type FakeLangfuse = {
  url: string
  requests: CapturedRequest[]
  scorePosts: RecordedScore[]
  scores: Map<string, RecordedScore>
  otelBodies: Record<string, unknown>[]
  unexpected: string[]
  setAvailable(value: boolean): void
  reset(): void
  close(): Promise<void>
}

export const SECRET_MARKERS = {
  bearer: 'SYNTHETIC_BEARER_SECRET',
  apiKey: 'sk-synthetic-APIKEY-SECRET',
  signedUrl: 'https://cos.example.invalid/raw.mp4?sig=SIGNED_URL_SECRET',
  dataUri: 'data:image/png;base64,SYNTHETIC_RAW_MEDIA_BYTES',
  reviewBearer: 'REVIEW_BEARER_SECRET',
  reviewUrl: 'https://cos.example.invalid/review.png?sig=REVIEW_URL_SECRET',
} as const

function recordOf(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : {}
}

function bodyOf(text: string): unknown {
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

async function readText(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  return Buffer.concat(chunks).toString('utf8')
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(payload),
  })
  response.end(payload)
}

export function spansOf(payload: Record<string, unknown>): JsonRecord[] {
  const spans: JsonRecord[] = []
  const resources = Array.isArray(payload.resourceSpans) ? payload.resourceSpans : []
  for (const resourceEntry of resources) {
    const resource = recordOf(resourceEntry)
    const scopes = Array.isArray(resource.scopeSpans) ? resource.scopeSpans : []
    for (const scopeEntry of scopes) {
      const scope = recordOf(scopeEntry)
      const list = Array.isArray(scope.spans) ? scope.spans : []
      for (const span of list) spans.push(recordOf(span))
    }
  }
  return spans
}

type FakeState = {
  available: boolean
  requests: CapturedRequest[]
  scorePosts: RecordedScore[]
  scores: Map<string, RecordedScore>
  otelBodies: Record<string, unknown>[]
  unexpected: string[]
  items: Map<string, unknown>
  observations: Map<string, Set<string>>
}

type FakeExchange = {
  state: FakeState
  captured: CapturedRequest
  url: URL
  response: ServerResponse
}

async function captureRequest(request: IncomingMessage, url: URL): Promise<CapturedRequest> {
  const text = await readText(request)
  return {
    method: request.method ?? 'GET',
    path: url.pathname,
    search: url.search,
    authorization:
      typeof request.headers.authorization === 'string' ? request.headers.authorization : undefined,
    body: bodyOf(text),
    text,
  }
}

function handleDatasetCreate(exchange: FakeExchange): boolean {
  const { captured, response } = exchange
  if (captured.method !== 'POST' || captured.path !== '/api/public/v2/datasets') return false
  send(response, 200, { id: 'dataset-local', ...recordOf(captured.body) })
  return true
}

function handleDatasetItemGet(exchange: FakeExchange): boolean {
  const { state, captured, response } = exchange
  const prefix = '/api/public/dataset-items/'
  if (captured.method !== 'GET' || !captured.path.startsWith(prefix)) return false
  const id = decodeURIComponent(captured.path.slice(prefix.length))
  if (state.items.has(id)) send(response, 200, { id, ...recordOf(state.items.get(id)) })
  else send(response, 404, { message: 'not found' })
  return true
}

function handleDatasetItemCreate(exchange: FakeExchange): boolean {
  const { state, captured, response } = exchange
  if (captured.method !== 'POST' || captured.path !== '/api/public/dataset-items') return false
  const body = recordOf(captured.body)
  state.items.set(String(body.id), body)
  send(response, 200, body)
  return true
}

function handleObservations(exchange: FakeExchange): boolean {
  const { state, captured, url, response } = exchange
  if (captured.method !== 'GET' || captured.path !== '/api/public/v2/observations') return false
  const traceId = url.searchParams.get('traceId') ?? ''
  const ids = [...(state.observations.get(traceId) ?? [])].map((id) => ({ id }))
  send(response, 200, { data: ids })
  return true
}

function handleOtel(exchange: FakeExchange): boolean {
  const { state, captured, response } = exchange
  if (captured.method !== 'POST' || captured.path !== '/api/public/otel/v1/traces') return false
  const payload = recordOf(captured.body)
  state.otelBodies.push(payload)
  for (const span of spansOf(payload)) {
    const traceId = String(span.traceId)
    const set = state.observations.get(traceId) ?? new Set<string>()
    set.add(String(span.spanId))
    state.observations.set(traceId, set)
  }
  send(response, 200, {})
  return true
}

function handleScore(exchange: FakeExchange): boolean {
  const { state, captured, response } = exchange
  if (captured.method !== 'POST' || captured.path !== '/api/public/scores') return false
  const score = recordOf(captured.body) as unknown as RecordedScore
  state.scorePosts.push(score)
  state.scores.set(score.id, score)
  send(response, 200, { id: score.id })
  return true
}

const FAKE_ROUTES: Array<(exchange: FakeExchange) => boolean> = [
  handleDatasetCreate,
  handleDatasetItemGet,
  handleDatasetItemCreate,
  handleObservations,
  handleOtel,
  handleScore,
]

function routeFake(exchange: FakeExchange): void {
  for (const route of FAKE_ROUTES) {
    if (route(exchange)) return
  }
  const { state, captured, response } = exchange
  state.unexpected.push(`${captured.method} ${captured.path}`)
  send(response, 404, { message: 'not found' })
}

async function handle(state: FakeState, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const captured = await captureRequest(request, url)
  state.requests.push(captured)
  if (!state.available) {
    send(response, 503, { message: 'synthetic unavailable' })
    return
  }
  routeFake({ state, captured, url, response })
}

export async function startFakeLangfuse(): Promise<FakeLangfuse> {
  const state: FakeState = {
    available: true,
    requests: [],
    scorePosts: [],
    scores: new Map(),
    otelBodies: [],
    unexpected: [],
    items: new Map(),
    observations: new Map(),
  }
  const server: Server = createServer((request, response) => {
    void handle(state, request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests: state.requests,
    scorePosts: state.scorePosts,
    scores: state.scores,
    otelBodies: state.otelBodies,
    unexpected: state.unexpected,
    setAvailable(value) {
      state.available = value
    },
    reset() {
      state.requests.length = 0
      state.scorePosts.length = 0
      state.scores.clear()
      state.otelBodies.length = 0
      state.unexpected.length = 0
      state.items.clear()
      state.observations.clear()
    },
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
