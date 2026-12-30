import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'

export class EditorApiError extends Error {
  override readonly name = 'EditorApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export async function requestObject(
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
    const code = typeof payload?.code === 'string' ? payload.code : 'EDITOR_REQUEST_FAILED'
    throw new EditorApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new EditorApiError('EDITOR_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export async function requestEditorAssetReadUrl(
  assetsBase: string,
  assetId: string,
  versionId: string,
): Promise<string> {
  const payload = await requestObject(
    `${assetsBase}/${encodeURIComponent(assetId)}/versions/${encodeURIComponent(versionId)}/read-grants`,
    postJson({ purpose: 'preview' }),
    '素材预览授权失败',
  )
  const grant = payload.grant
  if (typeof grant !== 'object' || grant === null || Array.isArray(grant)) {
    throw new Error('素材预览授权响应异常')
  }
  const url = (grant as Record<string, unknown>).url
  if (typeof url !== 'string' || url.length === 0) throw new Error('素材预览授权响应异常')
  return url
}
