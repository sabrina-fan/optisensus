import {
  parseEditorDetail,
  parseEditorState,
  parsePauseTrimAnalysis,
  type savePayloadOf,
} from './editor-model.ts'
import type {
  EditorPauseTrimAnalysisView,
  EditorRevisionDetail,
  EditorState,
  InitEditorForm,
} from './editor-types.ts'
import { EditorApiError, postJson, requestEditorAssetReadUrl, requestObject } from './asset-read-url.ts'

export { EditorApiError, requestEditorAssetReadUrl }

export function editorBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/editor`
}

function stateOf(payload: Record<string, unknown>): EditorState {
  const state = parseEditorState(payload)
  if (typeof payload.projectVersion === 'number') state.projectVersion = payload.projectVersion
  return state
}

export async function fetchEditorState(base: string): Promise<EditorState> {
  const payload = await requestObject(base, undefined, '工程剪辑加载失败')
  return stateOf(payload)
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
  projectVersion?: number,
): Promise<EditorState> {
  const payload = await requestObject(
    `${base}/init`,
    postJson({
      source: { assetId: source.id, versionId: source.versionId },
      width: form.width,
      height: form.height,
      fps: form.fps,
      frameCount: form.frameCount,
      ...(projectVersion === undefined ? {} : { projectVersion }),
      subtitles: form.subtitles.map((row) => ({
        fromFrame: row.fromFrame,
        toFrame: row.toFrame,
        text: row.text,
      })),
    }),
    '工程时间线初始化失败',
  )
  return stateOf(payload)
}

export async function saveEditorDraft(
  base: string,
  body: ReturnType<typeof savePayloadOf>,
  projectVersion?: number,
): Promise<EditorState> {
  const payload = await requestObject(
    `${base}/revisions`,
    postJson({ ...body, ...(projectVersion === undefined ? {} : { projectVersion }) }),
    '工程修订保存失败',
  )
  return stateOf(payload)
}

export async function createEditorPauseTrimAnalysis(
  base: string,
  redoOf?: string,
): Promise<EditorPauseTrimAnalysisView> {
  const payload = await requestObject(
    `${base}/pause-trim/analyses`,
    postJson(redoOf ? { redoOf } : {}),
    '停顿分析失败',
  )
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
