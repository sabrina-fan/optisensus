import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { parseManuscriptAnalysis, parseManuscriptDetail, parseManuscriptState } from './manuscript-wire.ts'
import type {
  ManuscriptAnalysis,
  ManuscriptAnalyzeBody,
  ManuscriptRevisionDetail,
  ManuscriptSaveBody,
  ManuscriptState,
  ManuscriptSubmitBody,
} from './manuscript-types.ts'

export class ManuscriptApiError extends Error {
  override readonly name = 'ManuscriptApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function manuscriptBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/manuscripts`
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
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'MANUSCRIPT_REQUEST_FAILED'
    throw new ManuscriptApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new ManuscriptApiError('MANUSCRIPT_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export async function fetchManuscriptState(base: string): Promise<ManuscriptState> {
  const payload = await requestObject(base, undefined, '原稿校对加载失败')
  return parseManuscriptState(payload)
}

export async function fetchManuscriptRevision(
  base: string,
  revision: number,
): Promise<ManuscriptRevisionDetail> {
  const payload = await requestObject(
    `${base}/revisions/${encodeURIComponent(String(revision))}`,
    undefined,
    '原稿修订加载失败',
  )
  return parseManuscriptDetail(payload)
}

export async function requestManuscriptAnalysis(
  base: string,
  body: ManuscriptAnalyzeBody,
): Promise<ManuscriptAnalysis> {
  const payload = await requestObject(`${base}/analyze`, postJson(body), '原稿自动匹配失败')
  return parseManuscriptAnalysis(payload)
}

export async function initializeManuscript(
  base: string,
  body: ManuscriptSubmitBody,
): Promise<ManuscriptState> {
  const payload = await requestObject(`${base}/init`, postJson(body), '原稿初版保存失败')
  return parseManuscriptState(payload)
}

export async function saveManuscriptRevision(
  base: string,
  body: ManuscriptSaveBody,
): Promise<ManuscriptState> {
  const payload = await requestObject(`${base}/revisions`, postJson(body), '原稿修订保存失败')
  return parseManuscriptState(payload)
}
