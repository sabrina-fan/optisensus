import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type {
  PreviewAssetSummary,
  PreviewCleanup,
  PreviewEnsureResponse,
  PreviewGap,
  PreviewMapResponse,
} from './preview-model.ts'

export { requestEditorAssetReadUrl } from './asset-read-url.ts'

export class PreviewClientError extends Error {
  override readonly name = 'PreviewClientError'
  readonly code: string
  readonly status: number
  readonly prompt: string
  readonly gap?: PreviewGap

  constructor(code: string, message: string, status: number, prompt: string, gap?: PreviewGap) {
    super(message)
    this.code = code
    this.status = status
    this.prompt = prompt
    if (gap !== undefined) this.gap = gap
  }
}

export function previewBasePath(workspaceId: string, workbench: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/projects/${encodeURIComponent(projectId)}/assets`
}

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
  allowStatus: readonly number[] = [],
): Promise<{ status: number; payload: JsonRecord }> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok && !allowStatus.includes(response.status)) {
    const code = typeof payload?.code === 'string' ? payload.code : 'PREVIEW_REQUEST_FAILED'
    const gap = payload?.gap as PreviewGap | undefined
    const prompt = typeof payload?.prompt === 'string' ? payload.prompt : safeErrorMessage(payload, fallback)
    throw new PreviewClientError(code, safeErrorMessage(payload, fallback), response.status, prompt, gap)
  }
  if (!payload) throw new PreviewClientError('PREVIEW_RESPONSE_INVALID', fallback, response.status, fallback)
  return { status: response.status, payload }
}

export async function fetchPreviewAssets(base: string): Promise<PreviewAssetSummary[]> {
  const { payload } = await requestObject(base, undefined, '素材列表加载失败')
  if (!Array.isArray(payload.assets)) throw new Error('素材列表响应异常')
  return payload.assets as PreviewAssetSummary[]
}

function versionPath(base: string, assetId: string, versionId: string, suffix: string): string {
  return `${base}/${encodeURIComponent(assetId)}/versions/${encodeURIComponent(versionId)}/preview${suffix}`
}

export async function ensurePreviewProxy(
  base: string,
  assetId: string,
  versionId: string,
): Promise<PreviewEnsureResponse> {
  const { payload } = await requestObject(
    versionPath(base, assetId, versionId, ''),
    postJson({}),
    '预览代理生成失败',
    [202],
  )
  const preview = payload.preview as PreviewEnsureResponse['preview'] | undefined
  if (!preview || typeof preview !== 'object') throw new Error('预览响应异常')
  return {
    status: payload.status === 'ok' ? 'ok' : 'pending',
    preview,
  }
}

export async function mapPreviewTime(
  base: string,
  assetId: string,
  versionId: string,
  seconds: string,
): Promise<PreviewMapResponse> {
  const { payload } = await requestObject(
    versionPath(base, assetId, versionId, '/map'),
    postJson({ seconds }),
    '预览时间映射失败',
  )
  const mapping = payload.mapping as PreviewMapResponse['mapping'] | undefined
  if (!mapping || typeof mapping !== 'object') throw new Error('映射响应异常')
  return { status: 'ok', mapping }
}

export async function releasePreviewLease(
  base: string,
  assetId: string,
  versionId: string,
  leaseId: string | undefined,
): Promise<boolean> {
  const { payload } = await requestObject(
    versionPath(base, assetId, versionId, '/lease/release'),
    postJson(leaseId === undefined ? {} : { leaseId }),
    '释放预览租约失败',
  )
  return payload.released === true
}

export async function cleanupPreviewProxy(
  base: string,
  assetId: string,
  versionId: string,
): Promise<PreviewCleanup> {
  const { payload } = await requestObject(
    versionPath(base, assetId, versionId, '/cleanup'),
    postJson({}),
    '清理预览代理失败',
  )
  const cleanup = payload.cleanup as PreviewCleanup | undefined
  if (!cleanup || typeof cleanup.outcome !== 'string') throw new Error('清理响应异常')
  return cleanup
}
