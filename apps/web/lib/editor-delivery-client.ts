import { EditorApiError } from './editor-client.ts'
import {
  extractDownloadName,
  parseExport,
  parseExportList,
  parseHandoffList,
  parseHandoffResult,
  parseRetryResult,
} from './editor-delivery-model.ts'
import type {
  DeliveryExport,
  ExportResolution,
  DeliveryExportItem,
  HandoffPayload,
  HandoffResult,
  HandoffView,
} from './editor-delivery-types.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'EDITOR_DELIVERY_REQUEST_FAILED'
    throw new EditorApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new EditorApiError('EDITOR_DELIVERY_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export async function createEditorHandoff(base: string, payload: HandoffPayload): Promise<HandoffResult> {
  const body = await requestObject(`${base}/handoffs`, postJson(payload), '任务交接失败')
  return parseHandoffResult(body)
}

export async function fetchEditorHandoffs(base: string): Promise<HandoffView[]> {
  const body = await requestObject(`${base}/handoffs`, undefined, '交接记录加载失败')
  return parseHandoffList(body).handoffs
}

export async function createEditorExport(
  base: string,
  revision?: number,
  resolution?: ExportResolution,
  requestId?: string,
): Promise<DeliveryExport> {
  const requestBody = { revision, resolution, requestId }
  const body = await requestObject(`${base}/exports`, postJson(requestBody), '成片与工程包导出失败')
  const result = parseExport(body)
  if (result.output?.resolution !== resolution || (revision !== undefined && result.revision !== revision))
    throw new EditorApiError('EDITOR_DELIVERY_RESPONSE_INVALID', '返回的成片规格或修订与请求不符', 502)
  return result
}

export async function fetchEditorExports(base: string): Promise<DeliveryExport[]> {
  const body = await requestObject(`${base}/exports`, undefined, '导出历史加载失败')
  return parseExportList(body)
}

export async function retryEditorExportItem(
  base: string,
  exportId: string,
  itemId: string,
): Promise<{ item: DeliveryExportItem; export: DeliveryExport }> {
  const body = await requestObject(
    `${base}/exports/${encodeURIComponent(exportId)}/items/${encodeURIComponent(itemId)}/retry`,
    postJson({}),
    '导出项重试失败',
  )
  return parseRetryResult(body)
}

export type DownloadedExport = { blob: Blob; fileName: string }

export async function downloadEditorExportItem(
  base: string,
  exportId: string,
  itemId: string,
  fallbackName = 'export.bin',
): Promise<DownloadedExport> {
  const response = await fetch(
    `${base}/exports/${encodeURIComponent(exportId)}/items/${encodeURIComponent(itemId)}/download`,
    {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: '*/*' },
    },
  )
  if (!response.ok) {
    const payload = await readJsonRecord(response)
    const code = typeof payload?.code === 'string' ? payload.code : 'EDITOR_DELIVERY_REQUEST_FAILED'
    throw new EditorApiError(code, safeErrorMessage(payload, '导出文件下载失败'), response.status)
  }
  const blob = await response.blob()
  if (blob.size === 0) {
    throw new EditorApiError('EDITOR_DELIVERY_RESPONSE_INVALID', '导出文件为空', response.status)
  }
  const fileName = extractDownloadName(response.headers.get('content-disposition'), fallbackName)
  return { blob, fileName }
}

export function triggerDeliveryDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName.replace(/[\\/]/gu, '_')
  anchor.style.display = 'none'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
