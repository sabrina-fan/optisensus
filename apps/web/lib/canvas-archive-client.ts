import type {
  CanvasArchiveExportValue,
  CanvasFrameCapture,
  CanvasFrameCaptureInput,
  CanvasFrameCaptureValue,
  CanvasArchiveFile,
  CanvasArchiveImportValue,
  CanvasArchiveReport,
  CanvasDocument,
  CanvasProject,
  CanvasProjectSummary,
  CanvasResult,
} from './canvas-archive-types.ts'
import {
  asRecord,
  base64Of,
  failureOf,
  fileNameFromDisposition,
  invalidResponse,
  networkFailure,
  parseCanvas,
  parseSummary,
  readPayload,
  requestJson,
  sha256Hex,
} from './canvas-archive-wire.ts'

export type * from './canvas-archive-types.ts'

function canvasArchiveBase(workspaceId: string): string {
  return `/api/ic/canvas/${encodeURIComponent(workspaceId)}`
}

function parseSummaries(items: unknown[], status: number): CanvasResult<CanvasProjectSummary[]> {
  const summaries: CanvasProjectSummary[] = []
  for (const item of items) {
    const summary = parseSummary(item)
    if (!summary) return invalidResponse(status)
    summaries.push(summary)
  }
  return { ok: true, value: summaries }
}

export async function listCanvases(workspaceId: string): Promise<CanvasResult<CanvasProjectSummary[]>> {
  const result = await requestJson(`${canvasArchiveBase(workspaceId)}/canvases`)
  if (!result.ok) return result
  if (result.payload.status !== 'ok' || !Array.isArray(result.payload.canvases)) {
    return invalidResponse(result.status)
  }
  return parseSummaries(result.payload.canvases, result.status)
}

function projectResult(payload: Record<string, unknown>, status: number): CanvasResult<CanvasProject> {
  if (payload.status !== 'ok') return invalidResponse(status)
  const canvas = parseCanvas(payload.canvas)
  return canvas ? { ok: true, value: canvas } : invalidResponse(status)
}

export async function openCanvas(
  workspaceId: string,
  canvasId: string,
): Promise<CanvasResult<CanvasProject>> {
  const result = await requestJson(
    `${canvasArchiveBase(workspaceId)}/canvases/${encodeURIComponent(canvasId)}`,
  )
  if (!result.ok) return result
  return projectResult(result.payload, result.status)
}

export async function renameCanvas(
  workspaceId: string,
  canvasId: string,
  expectedVersion: number,
  name: string,
): Promise<CanvasResult<CanvasProject>> {
  const result = await requestJson(
    `${canvasArchiveBase(workspaceId)}/canvases/${encodeURIComponent(canvasId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion, name }),
    },
  )
  if (!result.ok) return result
  return projectResult(result.payload, result.status)
}

export async function saveCanvasDocument(
  workspaceId: string,
  canvasId: string,
  expectedVersion: number,
  document: CanvasDocument,
): Promise<CanvasResult<CanvasProject>> {
  const result = await requestJson(
    `${canvasArchiveBase(workspaceId)}/canvases/${encodeURIComponent(canvasId)}/document`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion, document }),
    },
  )
  if (!result.ok) return result
  return projectResult(result.payload, result.status)
}

function isFramePosition(value: unknown): value is CanvasFrameCapture['position'] {
  return value === 'first' || value === 'last' || value === 'current'
}

function finiteNumberField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function recordField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

type FrameCaptureTextFields = Pick<
  CanvasFrameCapture,
  'nodeId' | 'edgeId' | 'title' | 'sha256' | 'assetVersionId' | 'sourceAssetVersionId'
>

type FrameCaptureNumberFields = Pick<
  CanvasFrameCapture,
  'frameIndex' | 'timeSeconds' | 'fps' | 'durationSeconds' | 'bytes' | 'width' | 'height'
>

function frameTextFields(record: Record<string, unknown>): FrameCaptureTextFields | undefined {
  const nodeId = recordField(record, 'nodeId')
  const edgeId = recordField(record, 'edgeId')
  const title = recordField(record, 'title')
  const sha256 = recordField(record, 'sha256')
  const assetVersionId = recordField(record, 'assetVersionId')
  const sourceAssetVersionId = recordField(record, 'sourceAssetVersionId')
  if (!nodeId || !edgeId || !title) return undefined
  if (!sha256 || !assetVersionId || !sourceAssetVersionId) return undefined
  return { nodeId, edgeId, title, sha256, assetVersionId, sourceAssetVersionId }
}

function frameNumberFields(record: Record<string, unknown>): FrameCaptureNumberFields | undefined {
  const frameIndex = finiteNumberField(record, 'frameIndex')
  const timeSeconds = finiteNumberField(record, 'timeSeconds')
  const fps = finiteNumberField(record, 'fps')
  const durationSeconds = finiteNumberField(record, 'durationSeconds')
  const bytes = finiteNumberField(record, 'bytes')
  const width = finiteNumberField(record, 'width')
  const height = finiteNumberField(record, 'height')
  if (frameIndex === undefined || timeSeconds === undefined || fps === undefined) return undefined
  if (durationSeconds === undefined) return undefined
  if (bytes === undefined || width === undefined || height === undefined) return undefined
  return { frameIndex, timeSeconds, fps, durationSeconds, bytes, width, height }
}

function parseFrameCapture(value: unknown): CanvasFrameCapture | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const text = frameTextFields(record)
  const numbers = frameNumberFields(record)
  if (!text || !numbers) return undefined
  if (!isFramePosition(record.position) || record.mimeType !== 'image/png') return undefined
  if (typeof record.previewMapped !== 'boolean') return undefined
  return {
    ...text,
    ...numbers,
    position: record.position,
    previewMapped: record.previewMapped,
    mimeType: 'image/png',
  }
}

export async function captureCanvasFrame(
  workspaceId: string,
  canvasId: string,
  input: CanvasFrameCaptureInput,
): Promise<CanvasResult<CanvasFrameCaptureValue>> {
  const result = await requestJson(
    `${canvasArchiveBase(workspaceId)}/canvases/${encodeURIComponent(canvasId)}/media/frame`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  if (!result.ok) return result
  if (result.payload.status !== 'ok') return invalidResponse(result.status)
  const canvas = parseCanvas(result.payload.canvas)
  const frame = parseFrameCapture(result.payload.frame)
  if (!canvas || !frame) return invalidResponse(result.status)
  return { ok: true, value: { canvas, frame } }
}

function parseImportedCanvases(items: unknown[], status: number): CanvasResult<CanvasProject[]> {
  const canvases: CanvasProject[] = []
  for (const item of items) {
    const canvas = parseCanvas(item)
    if (!canvas) return invalidResponse(status)
    canvases.push(canvas)
  }
  return { ok: true, value: canvases }
}

function readFailure(): { ok: false; error: { status: number; code: string; message: string } } {
  return {
    ok: false,
    error: {
      status: 0,
      code: 'CANVAS_ARCHIVE_READ_FAILED',
      message: '读取归档文件失败',
    },
  }
}

export async function importCanvasArchive(
  workspaceId: string,
  file: CanvasArchiveFile,
): Promise<CanvasResult<CanvasArchiveImportValue>> {
  let archiveSha256: string
  let archiveBase64: string
  try {
    archiveSha256 = await sha256Hex(file.bytes)
    archiveBase64 = base64Of(file.bytes)
  } catch {
    return readFailure()
  }
  const result = await requestJson(`${canvasArchiveBase(workspaceId)}/canvases/archive/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ archiveBase64, fileName: file.name, archiveSha256 }),
  })
  if (!result.ok) return result
  const payload = result.payload
  if (payload.status !== 'ok' || !Array.isArray(payload.canvases)) {
    return invalidResponse(result.status)
  }
  const canvases = parseImportedCanvases(payload.canvases, result.status)
  if (!canvases.ok) return canvases
  const reportRecord = asRecord(payload.report)
  if (!reportRecord) return invalidResponse(result.status)
  return {
    ok: true,
    value: { canvases: canvases.value, report: reportRecord as CanvasArchiveReport },
  }
}

export async function exportCanvasArchive(
  workspaceId: string,
  canvasId: string,
): Promise<CanvasResult<CanvasArchiveExportValue>> {
  let response: Response
  try {
    response = await fetch(
      `${canvasArchiveBase(workspaceId)}/canvases/${encodeURIComponent(canvasId)}/archive`,
      {
        method: 'GET',
        headers: { Accept: 'application/zip' },
        credentials: 'same-origin',
        cache: 'no-store',
      },
    )
  } catch {
    return networkFailure()
  }
  if (!response.ok) {
    const payload = await readPayload(response)
    return { ok: false, error: failureOf(response.status, payload, '导出画布归档失败') }
  }
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('application/zip')) {
    return invalidResponse(response.status)
  }
  const blob = await response.blob()
  const version = response.headers.get('x-canvas-version') ?? undefined
  return {
    ok: true,
    value: {
      blob,
      fileName: fileNameFromDisposition(
        response.headers.get('content-disposition'),
        `canvas-${canvasId}.zip`,
      ),
      ...(version === undefined ? {} : { version }),
    },
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName.replace(/[\\/]/gu, '_')
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type CanvasOperation = { kind: 'create' } | { kind: 'copy' | 'delete'; project: CanvasProject }

export async function manageCanvas(
  workspaceId: string,
  action: CanvasOperation,
): Promise<CanvasResult<CanvasProject | CanvasProjectSummary>> {
  const base = canvasArchiveBase(workspaceId) + '/canvases'
  if (action.kind === 'create') return createProject(base, { name: '未命名画布' })
  const { id, version, name } = action.project
  const path = base + '/' + encodeURIComponent(id)
  if (action.kind === 'copy')
    return createProject(path + '/copy', { expectedVersion: version, name: name + ' · 副本' })
  const result = await requestJson(path, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedVersion: version }),
  })
  if (!result.ok) return result
  const summary = parseSummary(result.payload.canvas)
  if (result.payload.status !== 'ok' || summary?.id !== id || summary.status !== 'deleted')
    return invalidResponse(result.status)
  return { ok: true, value: summary }
}

async function createProject(path: string, body: { name: string; expectedVersion?: number }) {
  const result = await requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return result.ok ? projectResult(result.payload, result.status) : result
}
