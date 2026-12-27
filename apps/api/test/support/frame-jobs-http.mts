import assert from 'node:assert/strict'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import { futureIso, type TaskEvent, type TaskHarness, type TaskScenario } from './tasks-http-harness.mts'

export type FrameJobView = {
  jobId: string
  intentKey: string
  taskKind: string
  status: string
  progress: number
  cancelRequested: boolean
  cancelState: string | null
  executionId: string | null
  executionStatus: string | null
  usageId: string | null
  output: Record<string, unknown> | null
  error: Record<string, unknown> | null
  intentContext: {
    projectRevision: number
    playerVersion: { versionId: string; fileName: string; kind: string; marker: string }
    mapping: Record<string, unknown>
    requestPoint: Record<string, unknown>
    attachmentsBefore: number
    attachmentCount: number
  }
  source: Record<string, unknown>
  outputPolicy: Record<string, unknown>
  writePolicy: Record<string, unknown>
  retryPolicy: Record<string, unknown>
  attempts: number
  createdAt: string
  updatedAt: string
  terminalAt: string | null
  outbox: {
    operation: string
    status: string
    attempts: number
    nextAttemptAt: string | null
    lastErrorCode: string | null
  }[]
  budget: { reservations: Record<string, unknown>[] }
  reconciliation: {
    businessTask: string
    businessAttempts: number
    platformExecution: string
    platformAttempts: string
    attachments: Record<string, unknown>
    registration: string
    settlement: string
  }
}

export type FrameJobBody = Record<string, unknown> & {
  intentKey: string
  source: Record<string, unknown>
  selection: Record<string, unknown>
  mapping: Record<string, unknown>
  output: Record<string, unknown>
}

export function frameSourceV1(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assetId: 'asset-cfr-a-v1',
    versionId: 'cfr-a-v1',
    fileName: 'cfr-a-v1.webm',
    kind: 'sample',
    marker: 'CFR-A-SAMPLE-V1',
    sha256: 'b'.repeat(64),
    byteSize: 524_288,
    objectVersion: 'source-cfr-a-v1',
    authorizationExpiresAt: futureIso(300_000),
    width: 1920,
    height: 1080,
    ...overrides,
  }
}

export function frameSourceV2(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return frameSourceV1({
    assetId: 'asset-cfr-a-v2',
    versionId: 'cfr-a-v2',
    marker: 'CFR-A-SAMPLE-V2',
    sha256: 'c'.repeat(64),
    objectVersion: 'source-cfr-a-v2',
    ...overrides,
  })
}

export function frameMapping(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 'cfr-a-mapping-v1',
    timeBaseNumerator: 1,
    timeBaseDenominator: 12000,
    frameIndex: 18,
    frameStartPts: 8640,
    frameEndPts: 9120,
    ...overrides,
  }
}

export function frameBody(intentKey: string, overrides: Record<string, unknown> = {}): FrameJobBody {
  return {
    intentKey,
    projectRevision: 1,
    source: frameSourceV1(),
    selection: {
      strategy: 'timestamp',
      point: { pts: 9000, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
    },
    mapping: frameMapping(),
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
    attachmentsBefore: 0,
    ...overrides,
  }
}

export function frameJobPath(sc: TaskScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/frame-jobs`
}

export function jobOf(response: ApiResponse, status: number): FrameJobView {
  assert.equal(response.status, status, `取帧任务响应异常: ${response.text}`)
  const body = response.body as { status?: string; job?: FrameJobView }
  assert.equal(body.status, 'ok')
  assert.ok(body.job, '响应应包含 job')
  return body.job
}

export function jobOfBody(response: ApiResponse, status: number): { job: FrameJobView; replayed: boolean } {
  const job = jobOf(response, status)
  return {
    job,
    replayed: (response.body as { replayed?: boolean }).replayed === true,
  }
}

export async function createFrameJob(
  h: TaskHarness,
  sc: TaskScenario,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<ApiResponse> {
  return createApiClient(h.base).request(frameJobPath(sc), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    headers,
    body,
  })
}

export async function getFrameJob(h: TaskHarness, sc: TaskScenario, jobId: string): Promise<ApiResponse> {
  return createApiClient(h.base).request(`${frameJobPath(sc)}/${jobId}`, {
    cookie: sc.group.account.cookie,
  })
}

export async function reconcileFrameJob(
  h: TaskHarness,
  sc: TaskScenario,
  jobId: string,
): Promise<ApiResponse> {
  return createApiClient(h.base).request(`${frameJobPath(sc)}/${jobId}/reconcile`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
  })
}

export async function listFrameJobs(h: TaskHarness, sc: TaskScenario): Promise<ApiResponse> {
  return createApiClient(h.base).request(frameJobPath(sc), {
    cookie: sc.group.account.cookie,
  })
}

export async function listFrameEvents(
  h: TaskHarness,
  sc: TaskScenario,
  jobId: string,
  options: { after?: number; lastEventId?: string; query?: string } = {},
): Promise<ApiResponse> {
  const query = options.query ?? (options.after === undefined ? '' : `?after=${options.after}`)
  return createApiClient(h.base).request(`${frameJobPath(sc)}/${jobId}/events${query}`, {
    cookie: sc.group.account.cookie,
    ...(options.lastEventId === undefined ? {} : { headers: { 'Last-Event-ID': options.lastEventId } }),
  })
}

export async function frameEvents(
  h: TaskHarness,
  sc: TaskScenario,
  jobId: string,
  options: { after?: number; lastEventId?: string } = {},
): Promise<TaskEvent[]> {
  const response = await listFrameEvents(h, sc, jobId, options)
  assert.equal(response.status, 200, `事件响应异常: ${response.text}`)
  return (response.body as { events: TaskEvent[] }).events
}

export type SseEvent = { id?: string; event?: string; data?: string }

export type SseReader = {
  status: number
  contentType: string
  next(): Promise<SseEvent>
  close(): Promise<void>
}

function parseSseBlock(block: string): SseEvent | undefined {
  const event: SseEvent = {}
  const data: string[] = []
  for (const line of block.split('\n')) {
    if (line.startsWith('id:')) event.id = line.slice(3).trim()
    else if (line.startsWith('event:')) event.event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).trim())
  }
  if (data.length > 0) event.data = data.join('\n')
  return Object.keys(event).length === 0 ? undefined : event
}

export async function openFrameSse(
  h: TaskHarness,
  sc: TaskScenario,
  jobId: string,
  options: { after?: number; lastEventId?: string } = {},
): Promise<SseReader> {
  const controller = new AbortController()
  const query = options.after === undefined ? '' : `?after=${options.after}`
  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
    Cookie: sc.group.account.cookie,
  }
  if (options.lastEventId !== undefined) headers['Last-Event-ID'] = options.lastEventId
  const response = await fetch(`${h.base}${frameJobPath(sc)}/${jobId}/events/stream${query}`, {
    headers,
    signal: controller.signal,
  })
  const stream = response.body
  if (!stream) throw new Error('SSE 响应应包含响应流')
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let closed = false

  async function next(): Promise<SseEvent> {
    for (;;) {
      const separator = buffer.indexOf('\n\n')
      if (separator !== -1) {
        const block = buffer.slice(0, separator)
        buffer = buffer.slice(separator + 2)
        const parsed = parseSseBlock(block)
        if (parsed !== undefined) return parsed
        continue
      }
      const chunk = await reader.read()
      if (chunk.done) throw new Error('SSE 流提前结束')
      buffer += decoder.decode(chunk.value, { stream: true })
    }
  }

  return {
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    next,
    close: async () => {
      if (closed) return
      closed = true
      controller.abort()
      await reader.cancel().catch(() => undefined)
    },
  }
}

export async function waitForIso(iso: string, extraMs = 25): Promise<void> {
  const delay = Date.parse(iso) - Date.now() + extraMs
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
}
