import type {
  CanvasArchiveIssue,
  CanvasArchiveReport,
  CanvasBackgroundMode,
  CanvasDocument,
  CanvasFailure,
  CanvasProject,
  CanvasProjectSummary,
  CanvasLayout,
  CanvasResult,
} from './canvas-archive-types.ts'
import { sha256HexOf } from './upload-stream.ts'

const pendingImports = new Set<string>()

export async function withCanvasImport<T>(
  workspaceId: string,
  identity: string,
  write: () => Promise<CanvasResult<T>>,
): Promise<CanvasResult<T>> {
  const slot = 'ic-import:' + sha256HexOf(new TextEncoder().encode(workspaceId + '\n' + identity))
  const busy = {
    ok: false as const,
    error: {
      code: 'CANVAS_PACKAGE_IMPORT_IN_PROGRESS',
      message: '同一份画布正在导入，请等待原操作完成',
      status: 409,
    },
  }
  if (pendingImports.has(slot)) return busy
  pendingImports.add(slot)
  try {
    const locks = globalThis.navigator?.locks
    if (!locks) return await write()
    return await locks.request(slot, { ifAvailable: true }, (lock) => (lock ? write() : busy))
  } finally {
    pendingImports.delete(slot)
  }
}

export function canvasArchiveBase(workspaceId: string): string {
  return `/api/ic/canvas/${encodeURIComponent(workspaceId)}`
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function isSummaryBase(record: Record<string, unknown>): boolean {
  return typeof record.id === 'string' && typeof record.name === 'string'
}

function isSummaryVersion(record: Record<string, unknown>): boolean {
  return typeof record.version === 'number' && Number.isSafeInteger(record.version)
}

function isSummaryStatus(record: Record<string, unknown>): boolean {
  return record.status === 'active' || record.status === 'deleted'
}

function isSummaryTime(record: Record<string, unknown>): boolean {
  return typeof record.createdAt === 'string' && typeof record.updatedAt === 'string'
}

function isSummaryDeleted(record: Record<string, unknown>): boolean {
  return record.deletedAt === null || typeof record.deletedAt === 'string'
}

function hasSummaryFields(record: Record<string, unknown>): boolean {
  const checks = [isSummaryBase, isSummaryVersion, isSummaryStatus, isSummaryTime, isSummaryDeleted]
  return checks.every((check) => check(record))
}

function tuple(value: unknown, size: number): value is number[] {
  return (
    Array.isArray(value) && value.length === size && value.every((v) => Number.isSafeInteger(v) && v >= 0)
  )
}

function validEdge(edge: unknown, count: number): edge is [number, number] {
  return tuple(edge, 2) && edge.every((i) => i < count)
}

function parseRects(values: unknown[]) {
  const nodes: CanvasLayout['nodes'] = []
  for (const node of values) {
    if (!tuple(node, 4)) return
    const [x, y, w, h] = node as CanvasLayout['nodes'][number]
    if (!w || !h || x + w > 1600 || y + h > 1000) return
    nodes.push([x, y, w, h])
  }
  return nodes
}

function parseLayout(value: unknown): CanvasLayout | undefined {
  const data = asRecord(value)
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) return
  if (!data.nodes.length || data.nodes.length > 64 || data.edges.length > 96) return
  const nodes = parseRects(data.nodes)
  if (!nodes) return
  const edges: CanvasLayout['edges'] = []
  for (const edge of data.edges) {
    if (!validEdge(edge, nodes.length)) return
    edges.push([edge[0], edge[1]])
  }
  return { nodes, edges }
}

export function parseSummary(value: unknown, includeLayout = false): CanvasProjectSummary | undefined {
  const record = asRecord(value)
  if (!record || !hasSummaryFields(record)) return undefined
  const layout =
    includeLayout && record.status === 'active' && record.deletedAt === null && parseLayout(record.layout)
  return {
    ...(layout ? { layout } : {}),
    id: record.id as string,
    name: record.name as string,
    version: record.version as number,
    status: record.status as 'active' | 'deleted',
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
    deletedAt: record.deletedAt as string | null,
  }
}

export function parseSummaries(
  items: unknown[],
  status: number,
  includeLayout: boolean,
): CanvasResult<CanvasProjectSummary[]> {
  const summaries: CanvasProjectSummary[] = []
  for (const item of items) {
    const summary = parseSummary(item, includeLayout)
    if (!summary) return invalidResponse(status)
    summaries.push(summary)
  }
  return { ok: true, value: summaries }
}

function isBackgroundMode(value: unknown): value is CanvasBackgroundMode {
  return value === 'dots' || value === 'lines' || value === 'blank'
}

function isViewportShape(viewport: Record<string, unknown>): boolean {
  return typeof viewport.x === 'number' && typeof viewport.y === 'number' && typeof viewport.k === 'number'
}

function isCanvasViewport(value: unknown): boolean {
  const viewport = asRecord(value)
  if (!viewport || !isViewportShape(viewport)) return false
  return Number.isFinite(viewport.k) && (viewport.k as number) > 0
}

function hasCanvasCollections(document: Record<string, unknown>): boolean {
  const collections = [document.nodes, document.edges, document.media]
  return collections.every((item) => Array.isArray(item))
}

export function isCanvasDocument(value: unknown): value is CanvasDocument {
  const document = asRecord(value)
  if (!document || !hasCanvasCollections(document)) return false
  return isBackgroundMode(document.backgroundMode) && isCanvasViewport(document.viewport)
}

export function parseCanvas(value: unknown): CanvasProject | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const summary = parseSummary(record)
  if (!summary || !isCanvasDocument(record.document)) return undefined
  return { ...summary, document: record.document }
}

export function parseImportedCanvases(items: unknown[], status: number): CanvasResult<CanvasProject[]> {
  const canvases: CanvasProject[] = []
  for (const item of items) {
    const canvas = parseCanvas(item)
    if (!canvas) return invalidResponse(status)
    canvases.push(canvas)
  }
  return { ok: true, value: canvases }
}

function redirectForFailure(failure: CanvasFailure): void {
  if (typeof window === 'undefined') return
  if (failure.status === 401) {
    window.location.assign('/login')
    return
  }
  if (failure.status === 403 && failure.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.location.assign('/change-password')
  }
}

export function failureOf(
  status: number,
  payload: Record<string, unknown> | undefined,
  fallbackMessage = '画布请求失败，请稍后重试',
): CanvasFailure {
  const failure: CanvasFailure = {
    status,
    code: text(payload?.code) ?? 'CANVAS_ARCHIVE_REQUEST_FAILED',
    message: text(payload?.message) ?? fallbackMessage,
  }
  const report = asRecord(payload?.report)
  if (report) failure.report = report as unknown as CanvasArchiveReport
  if (Array.isArray(payload?.issues)) failure.issues = payload.issues as CanvasArchiveIssue[]
  redirectForFailure(failure)
  return failure
}

export async function readPayload(response: Response): Promise<Record<string, unknown> | undefined> {
  const raw = await response.text().catch(() => '')
  if (raw.length === 0) return undefined
  try {
    return asRecord(JSON.parse(raw))
  } catch {
    return undefined
  }
}

type JsonReply =
  | { ok: true; status: number; payload: Record<string, unknown> }
  | { ok: false; error: CanvasFailure }

export function networkFailure(): { ok: false; error: CanvasFailure } {
  return {
    ok: false,
    error: {
      status: 0,
      code: 'CANVAS_ARCHIVE_NETWORK_ERROR',
      message: '网络异常，请稍后重试',
    },
  }
}

export function invalidResponse(status: number): { ok: false; error: CanvasFailure } {
  return {
    ok: false,
    error: {
      status,
      code: 'CANVAS_ARCHIVE_RESPONSE_INVALID',
      message: '业务响应异常，请稍后重试',
    },
  }
}

const defaultHeaders = { Accept: 'application/json' }

function requestInit(init: RequestInit): RequestInit {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', defaultHeaders.Accept)
  return { credentials: 'same-origin', cache: 'no-store', ...init, headers }
}

export async function requestJson(path: string, init: RequestInit = {}): Promise<JsonReply> {
  let response: Response
  try {
    response = await fetch(path, requestInit(init))
  } catch {
    return networkFailure()
  }
  const payload = await readPayload(response)
  if (!response.ok) return { ok: false, error: failureOf(response.status, payload) }
  if (!payload) return invalidResponse(response.status)
  return { ok: true, status: response.status, payload }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  const view = new Uint8Array(digest)
  return Array.from(view, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function base64Of(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  const parts: string[] = []
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)))
  }
  return globalThis.btoa(parts.join(''))
}

export function fileNameFromDisposition(value: string | null, fallback: string): string {
  if (!value) return fallback
  const match = /filename="([A-Za-z0-9._-]{1,128})"/u.exec(value)
  return match?.[1] ?? fallback
}
