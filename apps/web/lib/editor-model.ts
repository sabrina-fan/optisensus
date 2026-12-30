import { parseDetail, parseSummary } from './editor-layers.ts'
import type { PreviewAssetSummary } from './preview-model.ts'
import type {
  DraftReplacementRow,
  DraftSubtitleRow,
  EditorAssetKind,
  EditorDraft,
  EditorLayer,
  EditorPauseTrimAnalysisView,
  EditorPauseTrimCutReason,
  EditorPauseTrimDraft,
  EditorPauseTrimEvidence,
  EditorPauseTrimInterval,
  EditorPauseTrimOptions,
  EditorPauseTrimRequest,
  EditorPauseTrimSummary,
  EditorPreviewSegment,
  EditorRevisionDetail,
  EditorRevisionSummary,
  EditorSnapshot,
  EditorState,
  EditorSummarySubtitle,
  InitEditorForm,
} from './editor-types.ts'

export type EditorAssetOption = PreviewAssetSummary & {
  currentVersion: NonNullable<PreviewAssetSummary['currentVersion']>
  kind: EditorAssetKind
  versionId: string
}

export function assetKindOf(contentType: string): EditorAssetKind | null {
  const normalized = contentType.toLowerCase()
  if (normalized.startsWith('image/')) return 'image'
  if (normalized.startsWith('video/')) return 'video'
  return null
}

export function assetKindLabel(kind: EditorAssetKind): string {
  return kind === 'image' ? '图片' : '视频'
}

export function editorAssetOptions(assets: readonly PreviewAssetSummary[]): EditorAssetOption[] {
  const result: EditorAssetOption[] = []
  for (const asset of assets) {
    const currentVersion = asset.currentVersion
    if (!currentVersion) continue
    const kind = assetKindOf(currentVersion.contentType)
    if (!kind) continue
    result.push({ ...asset, currentVersion, kind, versionId: currentVersion.versionId })
  }
  return result
}

export function videoAssetOptions(assets: readonly EditorAssetOption[]): EditorAssetOption[] {
  return assets.filter((asset) => asset.kind === 'video')
}

export function defaultSourceAsset(assets: readonly EditorAssetOption[]): EditorAssetOption | undefined {
  return videoAssetOptions(assets)[0]
}

export function defaultReplacementAsset(assets: readonly EditorAssetOption[]): EditorAssetOption | undefined {
  return assets.find((asset) => asset.kind === 'image') ?? assets[0]
}

export function draftFromSnapshot(snapshot: EditorSnapshot): EditorDraft {
  return {
    replacements: snapshot.replacements.map((entry, index) => ({
      key: `replacement-${index}-${entry.asset.assetId}`,
      ...(snapshot.layers || entry.nodeId !== 'video-main' || entry.instance !== 'main'
        ? { nodeId: entry.nodeId, instance: entry.instance }
        : {}),
      assetId: entry.asset.assetId,
      versionId: entry.asset.versionId,
      fromFrame: entry.fromFrame,
      toFrame: entry.toFrame,
      ...(entry.x === undefined ? {} : { x: entry.x }),
      ...(entry.y === undefined ? {} : { y: entry.y }),
      ...(entry.sourceIn === undefined
        ? {}
        : {
            timing: {
              sourceIn: entry.sourceIn,
              ...(entry.sourceFrames === undefined ? {} : { sourceFrames: entry.sourceFrames }),
              ...(entry.endMode === undefined ? {} : { endMode: entry.endMode }),
            },
          }),
    })),
    subtitles: snapshot.subtitles.map((entry) => ({
      key: entry.id,
      id: entry.id,
      fromFrame: entry.fromFrame,
      toFrame: entry.toFrame,
      text: entry.text,
    })),
  }
}

export function createReplacementRow(
  key: string,
  asset: EditorAssetOption | undefined,
  fps: number,
  frameCount: number,
  layer?: Pick<EditorLayer, 'nodeId' | 'instance'>,
): DraftReplacementRow {
  const end = Math.max(1, Math.min(Math.floor(fps) || 1, frameCount))
  return {
    key,
    ...(layer ? { nodeId: layer.nodeId, instance: layer.instance, x: 50, y: 50 } : {}),
    assetId: asset?.id ?? '',
    versionId: asset?.versionId ?? '',
    fromFrame: 0,
    toFrame: end,
  }
}

export function createSubtitleRow(key: string, fps: number, frameCount: number): DraftSubtitleRow {
  const end = Math.max(1, Math.min(Math.floor(fps) || 1, frameCount))
  return { key, fromFrame: 0, toFrame: end, text: '' }
}

export function savePayloadOf(
  expectedRevision: number,
  draft: EditorDraft,
  pauseTrim?: EditorPauseTrimRequest,
) {
  return {
    expectedRevision,
    replacements: draft.replacements.map((row) => ({
      ...(row.nodeId === undefined ? {} : { nodeId: row.nodeId }),
      ...(row.instance === undefined ? {} : { instance: row.instance }),
      fromFrame: row.fromFrame,
      toFrame: row.toFrame,
      assetId: row.assetId,
      versionId: row.versionId,
      ...(row.x === undefined ? {} : { x: row.x }),
      ...(row.y === undefined ? {} : { y: row.y }),
      ...row.timing,
    })),
    subtitles: draft.subtitles.map((row) => ({
      ...(row.id === undefined ? {} : { id: row.id }),
      fromFrame: row.fromFrame,
      toFrame: row.toFrame,
      text: row.text,
    })),
    ...(pauseTrim === undefined ? {} : { pauseTrim }),
  }
}

const EDITOR_PAUSE_PADDING_MS = 200

export function pauseOptionsLabel(options: EditorPauseTrimOptions): string {
  return `静音阈值 ${options.noiseDb}dB · 最短静音 ${options.minDurationMs}ms · 两端各留白 ${EDITOR_PAUSE_PADDING_MS}ms`
}

const PAUSE_REASON_LABELS: Record<EditorPauseTrimCutReason, string> = {
  analysis_review_required: '分析结果需人工复核',
  voice_evidence_mismatch: '云端与本地人声证据不一致',
  no_voice_evidence: '缺少人声证据',
  voice_overlap: '剪辑点与人声重叠',
  local_voice_overlap: '剪辑点与本地人声重叠',
  duration_mismatch: '源时长与音频时长不一致',
  edge_pause: '停顿贴近片头或片尾',
  too_close_to_previous: '与前一切点间隔过近',
}

export function pauseCutReasonLabel(reason: string): string {
  return PAUSE_REASON_LABELS[reason as EditorPauseTrimCutReason] ?? reason
}

export function pauseCutStatusLabel(status: 'pending' | 'uncertain'): string {
  return status === 'pending' ? '待确认' : '不确定（不会应用）'
}

export function pauseIntervalLabel(interval: EditorPauseTrimInterval): string {
  const start = Number((interval.beginMs / 1000).toFixed(3))
  const end = Number((interval.endMs / 1000).toFixed(3))
  return `${start}s–${end}s`
}

export function pauseTrimSummaryLabel(summary: EditorPauseTrimSummary): string {
  if (!summary.enabled) return '停顿剪辑关闭 · 保留全片与全部原音轨'
  if (summary.appliedCutCount === 0) {
    return `停顿剪辑开启 · 待确认剪辑点 · 保留全片 ${summary.sourceFrameCount} 帧`
  }
  return `停顿剪辑开启 · 已确认 ${summary.appliedCutCount} 处 · 缩短 ${summary.removedFrames} 帧 · 输出 ${summary.outputFrameCount} 帧（${secondsLabel(summary.outputDurationSeconds)}）`
}

export function subtitlePositionText(subtitle: EditorSummarySubtitle): string {
  const mapped =
    typeof subtitle.outputFromFrame === 'number' &&
    typeof subtitle.outputToFrame === 'number' &&
    typeof subtitle.outputStartSeconds === 'number' &&
    typeof subtitle.outputEndSeconds === 'number'
  if (mapped) {
    return `输出 ${subtitle.outputFromFrame}–${subtitle.outputToFrame} 帧（${secondsLabel(subtitle.outputStartSeconds!)}–${secondsLabel(subtitle.outputEndSeconds!)}） · 源 ${subtitle.fromFrame}–${subtitle.toFrame} 帧`
  }
  return `${subtitle.fromFrame}–${subtitle.toFrame} 帧（${secondsLabel(subtitle.startSeconds)}–${secondsLabel(subtitle.endSeconds)}）`
}

export function pauseTrimDraftFromSnapshot(snapshot: EditorSnapshot | null): EditorPauseTrimDraft {
  const trim = snapshot?.pauseTrim
  if (!trim?.enabled) return { enabled: false, confirmedCutPointIds: [], touched: false }
  return {
    enabled: true,
    ...(trim.analysisId === undefined ? {} : { analysisId: trim.analysisId }),
    confirmedCutPointIds: [...trim.appliedCutIds],
    touched: true,
  }
}

export function pauseTrimRequestOf(draft: EditorPauseTrimDraft): EditorPauseTrimRequest | undefined {
  if (!draft.touched) return undefined
  if (!draft.enabled) return { enabled: false }
  return {
    enabled: true,
    ...(draft.analysisId === undefined ? {} : { analysisId: draft.analysisId }),
    confirmedCutPointIds: [...draft.confirmedCutPointIds],
  }
}

export function initPayloadOf(form: InitEditorForm, source: EditorAssetOption | undefined) {
  return {
    source: { assetId: source?.id ?? '', versionId: source?.versionId ?? '' },
    width: form.width,
    height: form.height,
    fps: form.fps,
    frameCount: form.frameCount,
    subtitles: form.subtitles.map((row) => ({
      fromFrame: row.fromFrame,
      toFrame: row.toFrame,
      text: row.text,
    })),
  }
}

const FRAME_MICROS = 1_000_000

export function replacementAssetChange(
  row: DraftReplacementRow,
  asset: { id: string; versionId: string } | undefined,
): Partial<DraftReplacementRow> {
  if (asset && asset.id === row.assetId && asset.versionId === row.versionId) {
    return { assetId: row.assetId, versionId: row.versionId }
  }
  return {
    assetId: asset?.id ?? '',
    versionId: asset?.versionId ?? '',
    timing: undefined,
  }
}

export function frameAtTime(seconds: number, fps: number, frameCount: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(fps) || fps <= 0 || frameCount < 1) {
    return 0
  }
  // Server timeline entries publish the frame start rounded to a microsecond.
  const current = Math.min(frameCount - 1, Math.floor(seconds * fps))
  const nextStart = Math.round(((current + 1) / fps) * FRAME_MICROS) / FRAME_MICROS
  return current + 1 < frameCount && seconds >= nextStart ? current + 1 : current
}

export function activeReplacementAt(snapshot: EditorSnapshot, frame: number) {
  return activeReplacementsAt(snapshot, frame)[0]
}

export function activeReplacementsAt(snapshot: EditorSnapshot, frame: number) {
  return snapshot.replacements.filter((entry) => frame >= entry.fromFrame && frame < entry.toFrame)
}

export function activeSubtitleAt(snapshot: EditorSnapshot, frame: number) {
  return snapshot.subtitles.find((entry) => frame >= entry.fromFrame && frame < entry.toFrame)
}

export function secondsLabel(seconds: number): string {
  return `${Number(seconds.toFixed(3))}s`
}

export function segmentDescription(segment: EditorPreviewSegment): string {
  const label = segment.kind === 'replacement' ? '替换片段' : '源片段'
  return `${label} · ${segment.fromFrame}-${segment.toFrame} 帧（${secondsLabel(segment.startSeconds)}-${secondsLabel(segment.endSeconds)}）· ${segment.asset.name}`
}

export function segmentKindLabel(kind: EditorPreviewSegment['kind']): string {
  return kind === 'replacement' ? '替换' : '源片'
}

export function revisionKindLabel(summary: EditorRevisionSummary): string {
  return summary.kind === 'initial' ? '初版' : '修订'
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function validPauseInterval(value: unknown): value is EditorPauseTrimInterval {
  return (
    isObject(value) &&
    isFiniteNumber(value.beginMs) &&
    isFiniteNumber(value.endMs) &&
    value.beginMs >= 0 &&
    value.endMs >= value.beginMs
  )
}

function validPauseIntervals(value: unknown): boolean {
  return Array.isArray(value) && value.every(validPauseInterval)
}

function validPauseOptions(value: unknown): value is EditorPauseTrimOptions {
  return isObject(value) && isFiniteNumber(value.noiseDb) && isFiniteNumber(value.minDurationMs)
}

function validPauseEvidenceBase(value: Record<string, unknown>): boolean {
  return isNonEmptyString(value.schemaVersion) && isNonEmptyString(value.timeBase)
}

function validPauseAudio(value: unknown): boolean {
  return isObject(value) && isObject(value.original) && isFiniteNumber(value.original.durationMs)
}

function validPauseLane(value: unknown): boolean {
  return isObject(value) && validPauseIntervals(value.intervals)
}

function validPauseComparison(value: unknown): boolean {
  return isObject(value) && typeof value.consistent === 'boolean'
}

function validPauseReview(value: unknown): boolean {
  if (!isObject(value)) return false
  if (typeof value.required !== 'boolean' || !Array.isArray(value.reasons)) return false
  return value.reasons.every((entry) => typeof entry === 'string')
}

function validPauseLanes(value: Record<string, unknown>): boolean {
  if (value.engine === 'ffmpeg' || value.schemaVersion === 'ffmpeg.silence.v1') {
    return (
      value.engine === 'ffmpeg' &&
      value.schemaVersion === 'ffmpeg.silence.v1' &&
      value.timeBase === 'milliseconds' &&
      !('voice' in value || 'localVoice' in value || 'voiceComparison' in value)
    )
  }
  return (
    validPauseLane(value.voice) &&
    validPauseLane(value.localVoice) &&
    validPauseComparison(value.voiceComparison)
  )
}

function validPauseEvidence(value: unknown): value is EditorPauseTrimEvidence {
  if (!isObject(value)) return false
  return (
    validPauseEvidenceBase(value) &&
    validPauseAudio(value.audio) &&
    validPauseLane(value.silence) &&
    validPauseLanes(value) &&
    validPauseReview(value.review)
  )
}

function validPauseCutPoint(value: unknown): boolean {
  if (!isObject(value)) return false
  if (!isNonEmptyString(value.id)) return false
  for (const field of [
    'silenceStartMs',
    'silenceEndMs',
    'cutStartMs',
    'cutEndMs',
    'fromFrame',
    'toFrame',
  ] as const) {
    if (!isFiniteNumber(value[field])) return false
  }
  if (value.status !== 'pending' && value.status !== 'uncertain') return false
  return Array.isArray(value.reasons) && value.reasons.every((reason) => typeof reason === 'string')
}

function validPauseAnalysisBase(raw: Record<string, unknown>): boolean {
  return (
    isNonEmptyString(raw.analysisId) &&
    isNonEmptyString(raw.sourceAssetId) &&
    isNonEmptyString(raw.sourceVersionId) &&
    isFiniteNumber(raw.sourceDurationMs) &&
    raw.sourceDurationMs >= 0 &&
    isNonEmptyString(raw.speechAnalysisId) &&
    isNonEmptyString(raw.createdAt)
  )
}

function validPauseAnalysisPayload(raw: Record<string, unknown>): boolean {
  return (
    validPauseAnalysisBase(raw) &&
    validPauseOptions(raw.options) &&
    validPauseEvidence(raw.evidence) &&
    Array.isArray(raw.cutPoints) &&
    raw.cutPoints.every(validPauseCutPoint)
  )
}

export function parsePauseTrimAnalysis(payload: Record<string, unknown>): EditorPauseTrimAnalysisView {
  if (payload.status !== 'ok' || !isObject(payload.analysis)) {
    throw new Error('停顿分析响应异常')
  }
  const raw = payload.analysis
  if (!validPauseAnalysisPayload(raw)) throw new Error('停顿分析响应异常')
  return raw as unknown as EditorPauseTrimAnalysisView
}

export function parseEditorState(payload: Record<string, unknown>): EditorState {
  if (payload.status !== 'ok' || !isObject(payload.editor)) throw new Error('工程剪辑响应异常')
  const raw = payload.editor
  if (typeof raw.initialized !== 'boolean' || !Array.isArray(raw.revisions)) {
    throw new Error('工程剪辑响应异常')
  }
  if (raw.currentRevision !== null && typeof raw.currentRevision !== 'number') {
    throw new Error('工程剪辑响应异常')
  }
  const revisions = raw.revisions.map(parseSummary)
  const active = raw.active == null ? null : parseDetail(raw.active)
  const currentRevision = raw.currentRevision
  const layers = active?.layers
  return { initialized: raw.initialized, currentRevision, revisions, active, ...(layers ? { layers } : {}) }
}

export function parseEditorDetail(payload: Record<string, unknown>): EditorRevisionDetail {
  if (payload.status !== 'ok' || !isObject(payload.detail)) throw new Error('工程修订响应异常')
  return parseDetail(payload.detail)
}

export function editorAssetRefKey(assetId: string, versionId: string): string {
  return `${assetId}:${versionId}`
}
