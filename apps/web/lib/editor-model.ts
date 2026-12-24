import type { PreviewAssetSummary } from './preview-model.ts'
import type {
  DraftReplacementRow,
  DraftSubtitleRow,
  EditorAssetKind,
  EditorDraft,
  EditorPreviewSegment,
  EditorRevisionDetail,
  EditorRevisionSummary,
  EditorSnapshot,
  EditorState,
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
      assetId: entry.asset.assetId,
      versionId: entry.asset.versionId,
      fromFrame: entry.fromFrame,
      toFrame: entry.toFrame,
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
): DraftReplacementRow {
  const end = Math.max(1, Math.min(Math.floor(fps) || 1, frameCount))
  return {
    key,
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

export function savePayloadOf(expectedRevision: number, draft: EditorDraft) {
  return {
    expectedRevision,
    replacements: draft.replacements.map((row) => ({
      fromFrame: row.fromFrame,
      toFrame: row.toFrame,
      assetId: row.assetId,
      versionId: row.versionId,
    })),
    subtitles: draft.subtitles.map((row) => ({
      ...(row.id === undefined ? {} : { id: row.id }),
      fromFrame: row.fromFrame,
      toFrame: row.toFrame,
      text: row.text,
    })),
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

export function frameAtTime(seconds: number, fps: number, frameCount: number): number {
  if (!Number.isFinite(seconds) || !Number.isFinite(fps) || fps <= 0) return 0
  return Math.max(0, Math.min(frameCount - 1, Math.floor(seconds * fps)))
}

export function activeReplacementAt(snapshot: EditorSnapshot, frame: number) {
  return snapshot.replacements.find((entry) => frame >= entry.fromFrame && frame < entry.toFrame)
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

function parseSummary(raw: unknown): EditorRevisionSummary {
  if (!isObject(raw) || typeof raw.revision !== 'number' || typeof raw.description !== 'string') {
    throw new Error('工程修订摘要响应异常')
  }
  return raw as unknown as EditorRevisionSummary
}

function parseDetail(raw: unknown): EditorRevisionDetail {
  if (!isObject(raw) || typeof raw.revision !== 'number' || !isObject(raw.snapshot)) {
    throw new Error('工程修订响应异常')
  }
  if (!isObject(raw.summary) || !isObject(raw.preview)) throw new Error('工程修订响应异常')
  return raw as unknown as EditorRevisionDetail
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
  const active = raw.active === null || raw.active === undefined ? null : parseDetail(raw.active)
  const currentRevision = typeof raw.currentRevision === 'number' ? raw.currentRevision : null
  return { initialized: raw.initialized, currentRevision, revisions, active }
}

export function parseEditorDetail(payload: Record<string, unknown>): EditorRevisionDetail {
  if (payload.status !== 'ok' || !isObject(payload.detail)) throw new Error('工程修订响应异常')
  return parseDetail(payload.detail)
}

export function editorAssetRefKey(assetId: string, versionId: string): string {
  return `${assetId}:${versionId}`
}
