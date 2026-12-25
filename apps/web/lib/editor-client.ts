import { parseEditorDetail, parseEditorState, parsePauseTrimAnalysis } from './editor-model.ts'
import type {
  EditorPauseTrimAnalysisView,
  EditorPauseTrimRequest,
  EditorRevisionDetail,
  EditorState,
  InitEditorForm,
} from './editor-types.ts'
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

export function editorBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/editor`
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
    const code = typeof payload?.code === 'string' ? payload.code : 'EDITOR_REQUEST_FAILED'
    throw new EditorApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new EditorApiError('EDITOR_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export async function fetchEditorState(base: string): Promise<EditorState> {
  const payload = await requestObject(base, undefined, '工程剪辑加载失败')
  return parseEditorState(payload)
}

export async function fetchEditorRevision(base: string, revision: number): Promise<EditorRevisionDetail> {
  const payload = await requestObject(
    `${base}/revisions/${encodeURIComponent(String(revision))}`,
    undefined,
    '工程修订加载失败',
  )
  return parseEditorDetail(payload)
}

export async function initializeEditor(
  base: string,
  form: InitEditorForm,
  source: { id: string; versionId: string },
): Promise<EditorState> {
  const payload = await requestObject(
    `${base}/init`,
    postJson({
      source: { assetId: source.id, versionId: source.versionId },
      width: form.width,
      height: form.height,
      fps: form.fps,
      frameCount: form.frameCount,
      subtitles: form.subtitles.map((row) => ({
        fromFrame: row.fromFrame,
        toFrame: row.toFrame,
        text: row.text,
      })),
    }),
    '工程时间线初始化失败',
  )
  return parseEditorState(payload)
}

export async function saveEditorDraft(
  base: string,
  body: {
    expectedRevision: number
    replacements: { fromFrame: number; toFrame: number; assetId: string; versionId: string }[]
    subtitles: { id?: string; fromFrame: number; toFrame: number; text: string }[]
    pauseTrim?: EditorPauseTrimRequest
  },
): Promise<EditorState> {
  const payload = await requestObject(`${base}/revisions`, postJson(body), '工程修订保存失败')
  return parseEditorState(payload)
}

export async function createEditorPauseTrimAnalysis(base: string): Promise<EditorPauseTrimAnalysisView> {
  const payload = await requestObject(`${base}/pause-trim/analyses`, postJson({}), '停顿分析失败')
  return parsePauseTrimAnalysis(payload)
}

export async function fetchEditorPauseTrimAnalysis(
  base: string,
  analysisId: string,
): Promise<EditorPauseTrimAnalysisView> {
  const payload = await requestObject(
    `${base}/pause-trim/analyses/${encodeURIComponent(analysisId)}`,
    undefined,
    '停顿分析加载失败',
  )
  return parsePauseTrimAnalysis(payload)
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
