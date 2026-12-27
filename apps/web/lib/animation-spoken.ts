import { animationBasePath } from './animation-client.ts'
import { editorBasePath, fetchEditorState, saveEditorDraft } from './editor-client.ts'
import { draftFromSnapshot, parsePauseTrimAnalysis, savePayloadOf } from './editor-model.ts'
import type { EditorPauseTrimAnalysisView, EditorRevisionDetail } from './editor-types.ts'
import { asRecord, readJsonRecord, safeErrorMessage } from './identity-client.ts'
import { fetchScriptPairingBoard } from './script-pairing-client.ts'
import type { ScriptPairingVideoView } from './script-pairing-types.ts'

export type SpokenProject = { workspaceId: string; projectId: string }
export type SpokenSource = {
  active: EditorRevisionDetail
  video: ScriptPairingVideoView
  draftRevision: number
}
export type SpokenReview = { sentences: string[]; analysis: EditorPauseTrimAnalysisView | null }

function matches(video: ScriptPairingVideoView, active: EditorRevisionDetail) {
  const { asset } = active.snapshot.source
  return (
    video.assetId === asset.assetId &&
    video.versionId === asset.versionId &&
    video.sha256 === asset.sha256 &&
    video.byteSize === asset.byteSize
  )
}

function readySources(videos: ScriptPairingVideoView[], active: EditorRevisionDetail) {
  const sources: SpokenSource[] = []
  for (const video of videos) {
    const draft = video.draft
    if (
      !video.manuscript &&
      ['missing', 'none'].includes(video.pairing.status) &&
      draft?.status === 'ready' &&
      draft.original &&
      draft.transcriptionId &&
      draft.videoId === video.videoId
    ) {
      sources.push({ video, active, draftRevision: draft.revision })
    }
  }
  return sources
}

export async function spokenProject({ workspaceId, projectId }: SpokenProject) {
  const base = editorBasePath(workspaceId, projectId)
  const [editor, board] = await Promise.all([
    fetchEditorState(base),
    fetchScriptPairingBoard(
      '/api/workbench/workspaces/' +
        encodeURIComponent(workspaceId) +
        '/workbenches/cy/projects/' +
        encodeURIComponent(projectId) +
        '/script-pairings',
    ),
  ])
  const active = editor.active
  if (!active) return { hint: '先在原片配稿中生成底稿，再用同一原片初始化工程。' }
  const videos = board.videos.filter((v) => matches(v, active))
  if (!videos.length) return { hint: '当前工程原片尚未配稿。请在原片配稿中核对素材版本。' }
  const sources = readySources(videos, active)
  if (!sources.length) return { hint: '请在原片配稿中选择不使用文案，并核对转写底稿是否就绪。' }
  return { sources }
}

function changed(): never {
  throw new Error('原片、底稿或工程修订已变化，请重新核对。')
}

function sentencesOf(value: unknown) {
  if (!Array.isArray(value)) changed()
  return value.map((row: unknown) => {
    const text = asRecord(row)?.text
    if (typeof text !== 'string') changed()
    return text
  })
}

function checkTimeline(value: unknown, source: SpokenSource) {
  const actual = asRecord(value)
  const expected = source.active.snapshot.source
  if (
    actual?.frames !== expected.frameCount ||
    actual.fps !== expected.fps ||
    actual.width !== expected.width ||
    actual.height !== expected.height
  )
    changed()
}

function responseSentences(
  payload: Record<string, unknown> | undefined,
  source: SpokenSource,
  trim: boolean,
) {
  const { video, active, draftRevision } = source
  const spoken = asRecord(payload?.spoken)
  if (
    payload?.status !== 'ok' ||
    spoken?.videoId !== video.videoId ||
    spoken.draftRevision !== draftRevision ||
    spoken.revision !== active.revision ||
    spoken.trim !== trim
  )
    changed()
  checkTimeline(spoken.timeline, source)
  return sentencesOf(spoken.sentences)
}

export async function prepareSpoken(
  project: SpokenProject,
  source: SpokenSource,
  trim: boolean,
): Promise<SpokenReview> {
  const { video, active, draftRevision } = source
  const body = { videoId: video.videoId, draftRevision, expectedRevision: active.revision, trim }
  const base = animationBasePath(project.workspaceId, project.projectId)
  const response = await fetch(base + '/spoken/prepare', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await readJsonRecord(response)
  if (response.status === 409) changed()
  if (!response.ok) throw new Error(safeErrorMessage(payload, '口播准备失败，请重新核对。'))
  if (!payload) changed()
  const sentences = responseSentences(payload, source, trim)
  const analysis = trim ? parsePauseTrimAnalysis(payload) : null
  if (analysis && (analysis.sourceAssetId !== video.assetId || analysis.sourceVersionId !== video.versionId))
    changed()
  return { analysis, sentences }
}

export async function confirmSpoken(
  project: SpokenProject,
  source: SpokenSource,
  analysis: EditorPauseTrimAnalysisView,
  ids: string[],
) {
  // 再核对无稿状态与原片引用，不发起新分析。写入时再由工程服务检查修订和剪点。
  await prepareSpoken(project, source, false)
  const { active } = source
  const body = savePayloadOf(active.revision, draftFromSnapshot(active.snapshot), {
    enabled: true,
    analysisId: analysis.analysisId,
    confirmedCutPointIds: ids,
  })
  const saved = await saveEditorDraft(editorBasePath(project.workspaceId, project.projectId), body)
  if (
    !saved.active ||
    saved.active.revision !== active.revision + 1 ||
    saved.active.snapshot.pauseTrim?.analysisId !== analysis.analysisId
  )
    changed()
  return { ...source, active: saved.active }
}
