import type { EditorState } from './editor-types.ts'
import type { PreviewAssetSummary } from './preview-model.ts'
import { codePointCount } from './manuscript-parse.ts'
import type {
  AlignmentMode,
  InsertionDraft,
  InsertionInput,
  ManuscriptAnalyzeBody,
  ManuscriptAssetOption,
  ManuscriptCue,
  ManuscriptDraftCue,
  ManuscriptPreviewSegment,
  ManuscriptSnapshot,
  ManuscriptSourceDraft,
  ManuscriptSubmitBody,
} from './manuscript-types.ts'

export const MODE_LABELS: Readonly<Record<AlignmentMode, string>> = {
  aligned: '自动匹配',
  mismatch: '匹配不足保留',
  transcribed: '转写保留',
}

const DEFAULT_INSERTION_LABEL = '用户提供的截图'
const DEFAULT_INSERTION_DURATION = 3.24
const NEAR_END_FACTOR = 0.65

export type ManuscriptTimelineSeed = {
  fps: number
  frameCount: number
  cues: { id: string; fromFrame: number; toFrame: number; text: string }[]
}

type DraftPlanInsertion = {
  key: string
  atSeconds: number
  durationSeconds: number
  label: string
  asset: ManuscriptAssetOption
  startFrame: number
  endFrame: number
  input: InsertionInput
}

export type DraftPlanResult = {
  segments: ManuscriptPreviewSegment[]
  insertions: DraftPlanInsertion[]
  error: string | null
}

function roundHalfEven(value: number): number {
  const lower = Math.floor(value)
  const fraction = value - lower
  if (fraction < 0.5) return lower
  if (fraction > 0.5) return lower + 1
  return lower % 2 === 0 ? lower : lower + 1
}

function secondsOf(frames: number, fps: number): number {
  return Math.round((frames / fps) * 1_000_000) / 1_000_000
}

function assetOptionKey(asset: { assetId: string; versionId: string }): string {
  return `${asset.assetId}\u0000${asset.versionId}`
}

export function manuscriptAssetOptions(assets: readonly PreviewAssetSummary[]): ManuscriptAssetOption[] {
  const options: ManuscriptAssetOption[] = []
  for (const asset of assets) {
    const version = asset.currentVersion
    if (!version) continue
    if (!version.contentType.toLowerCase().startsWith('image/')) continue
    options.push({
      assetId: asset.id,
      versionId: version.versionId,
      name: asset.name,
      kind: 'image',
      contentType: version.contentType,
      fileName: version.fileName,
    })
  }
  return options
}

export function editorSeedOf(editor: EditorState | null): ManuscriptTimelineSeed | null {
  const active = editor?.active
  if (!editor?.initialized || !active) return null
  const source = active.snapshot.source
  return {
    fps: source.fps,
    frameCount: source.frameCount,
    cues: active.snapshot.subtitles.map((subtitle) => ({
      id: subtitle.id,
      fromFrame: subtitle.fromFrame,
      toFrame: subtitle.toFrame,
      text: subtitle.text,
    })),
  }
}

export function draftCuesOf(cues: readonly ManuscriptCue[]): ManuscriptDraftCue[] {
  return cues.map((cue) => ({
    id: cue.id,
    fromFrame: cue.fromFrame,
    toFrame: cue.toFrame,
    heardText: cue.heardText,
    autoText: cue.autoText,
    text: cue.text,
  }))
}

export function sourceDraftOfSnapshot(snapshot: ManuscriptSnapshot): ManuscriptSourceDraft {
  const { source } = snapshot
  return {
    format: source.format,
    fileName: source.fileName,
    byteSize: source.byteSize,
    parsedBy: source.parsedBy,
    text: source.text,
    paragraphs: source.paragraphs,
    charCount: source.charCount,
  }
}

export function insertionDraftsOfSnapshot(snapshot: ManuscriptSnapshot): InsertionDraft[] {
  return snapshot.insertions.map((insertion) => ({
    key: `saved-${insertion.id}`,
    assetId: insertion.asset.assetId,
    versionId: insertion.asset.versionId,
    atSeconds: String(insertion.atSeconds),
    durationSeconds: String(insertion.durationSeconds),
    label: insertion.label,
  }))
}

export function createInsertionDraft(
  key: string,
  asset: ManuscriptAssetOption | undefined,
  atSeconds = '',
): InsertionDraft {
  return {
    key,
    assetId: asset?.assetId ?? '',
    versionId: asset?.versionId ?? '',
    atSeconds,
    durationSeconds: '',
    label: '',
  }
}

export function nextInsertionKey(drafts: readonly InsertionDraft[]): string {
  const used = new Set(drafts.map((draft) => draft.key))
  let index = drafts.length + 1
  while (used.has(`insertion-${index}`)) index += 1
  return `insertion-${index}`
}

export function updateCueText(
  cues: readonly ManuscriptDraftCue[],
  id: string,
  text: string,
): ManuscriptDraftCue[] {
  return cues.map((cue) => (cue.id === id ? { ...cue, text } : cue))
}

export function restoreCueText(cues: readonly ManuscriptDraftCue[], id: string): ManuscriptDraftCue[] {
  return cues.map((cue) => (cue.id === id ? { ...cue, text: cue.autoText } : cue))
}

function assetSelectValue(draft: InsertionDraft): string {
  if (draft.assetId.length === 0 || draft.versionId.length === 0) return ''
  return assetOptionKey(draft)
}

function invalid(message: string): DraftPlanResult {
  return { segments: [], insertions: [], error: message }
}

type ParsedInsertionDraft = {
  key: string
  asset: ManuscriptAssetOption
  atSeconds: number
  durationSeconds: number
  label: string
  startFrame: number
  endFrame: number
  input: InsertionInput
}

function parseAtSeconds(raw: string): number | string {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return '截图时间无效。'
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0 || value >= 1800) return '截图时间无效。'
  return value
}

function parseDurationSeconds(raw: string): number | string {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return DEFAULT_INSERTION_DURATION
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value <= 0 || value > 1800) return '插图时长无效。'
  return value
}

function parseDraftTiming(
  draft: InsertionDraft,
  timeline: { fps: number; frameCount: number },
): { atSeconds: number; durationSeconds: number; startFrame: number; endFrame: number } | string {
  const atSeconds = parseAtSeconds(draft.atSeconds)
  if (typeof atSeconds === 'string') return atSeconds
  const durationSeconds = parseDurationSeconds(draft.durationSeconds)
  if (typeof durationSeconds === 'string') return durationSeconds
  if (atSeconds * timeline.fps >= timeline.frameCount) {
    return '截图时间超过配音时长，请修改后再生成。'
  }
  const startFrame = Math.min(timeline.frameCount - 1, roundHalfEven(atSeconds * timeline.fps))
  const durationFrames = roundHalfEven(durationSeconds * timeline.fps)
  if (durationFrames < 1) return '插图时长无效。'
  const clippedEnd = Math.min(timeline.frameCount, startFrame + durationFrames)
  const nearEnd = timeline.frameCount - clippedEnd < timeline.fps * NEAR_END_FACTOR
  return {
    atSeconds,
    durationSeconds,
    startFrame,
    endFrame: nearEnd ? timeline.frameCount : clippedEnd,
  }
}

function labelOfDraft(draft: InsertionDraft): string | undefined {
  if (codePointCount(draft.label) > 32) return undefined
  return draft.label.replace(/\s+/gu, ' ').trim()
}

function parseDraft(
  draft: InsertionDraft,
  timeline: { fps: number; frameCount: number },
  assetsByKey: ReadonlyMap<string, ManuscriptAssetOption>,
): ParsedInsertionDraft | string {
  const asset = assetsByKey.get(assetSelectValue(draft))
  if (!asset) return '请先选择插图素材。'
  const label = labelOfDraft(draft)
  if (label === undefined) return '图片说明最多 32 个字。'
  const timing = parseDraftTiming(draft, timeline)
  if (typeof timing === 'string') return timing
  const cleanLabel = label.length === 0 ? DEFAULT_INSERTION_LABEL : label
  const input: InsertionInput = {
    assetId: asset.assetId,
    versionId: asset.versionId,
    atSeconds: timing.atSeconds,
    ...(draft.durationSeconds.trim().length > 0 ? { durationSeconds: timing.durationSeconds } : {}),
    ...(label.length > 0 ? { label } : {}),
  }
  return {
    key: draft.key,
    asset,
    atSeconds: timing.atSeconds,
    durationSeconds: timing.durationSeconds,
    label: cleanLabel,
    startFrame: timing.startFrame,
    endFrame: timing.endFrame,
    input,
  }
}

function overlapOf(insertions: readonly DraftPlanInsertion[]): boolean {
  const sorted = [...insertions].sort((left, right) => left.startFrame - right.startFrame)
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1]
    const current = sorted[index]
    if (previous && current && previous.endFrame > current.startFrame) return true
  }
  return false
}

function previewSegmentsOf(
  timeline: { fps: number; frameCount: number },
  insertions: readonly DraftPlanInsertion[],
): ManuscriptPreviewSegment[] {
  const sorted = [...insertions].sort((left, right) => left.startFrame - right.startFrame)
  const segments: ManuscriptPreviewSegment[] = []
  let cursor = 0
  for (const insertion of sorted) {
    if (cursor < insertion.startFrame) {
      segments.push({ kind: 'source', fromFrame: cursor, toFrame: insertion.startFrame })
    }
    segments.push({
      kind: 'insertion',
      fromFrame: insertion.startFrame,
      toFrame: insertion.endFrame,
      key: insertion.key,
      label: insertion.label,
      assetId: insertion.asset.assetId,
      assetName: insertion.asset.name,
    })
    cursor = insertion.endFrame
  }
  if (cursor < timeline.frameCount) {
    segments.push({ kind: 'source', fromFrame: cursor, toFrame: timeline.frameCount })
  }
  return segments
}

export function draftPlanOf(
  timeline: { fps: number; frameCount: number },
  drafts: readonly InsertionDraft[],
  assets: readonly ManuscriptAssetOption[],
): DraftPlanResult {
  const assetsByKey = new Map<string, ManuscriptAssetOption>()
  for (const asset of assets) assetsByKey.set(assetOptionKey(asset), asset)
  const insertions: DraftPlanInsertion[] = []
  for (const draft of drafts) {
    const parsed = parseDraft(draft, timeline, assetsByKey)
    if (typeof parsed === 'string') return invalid(parsed)
    insertions.push(parsed)
  }
  if (overlapOf(insertions)) return invalid('插图时段不能重叠。')
  return {
    segments: previewSegmentsOf(timeline, insertions),
    insertions,
    error: null,
  }
}

export function submitBodyOf(input: {
  source: ManuscriptSourceDraft
  timeline: { fps: number; frameCount: number }
  cues: readonly ManuscriptDraftCue[]
  insertions: readonly InsertionInput[]
}): ManuscriptSubmitBody {
  const { source, timeline, cues, insertions } = input
  return {
    manuscript: {
      format: source.format,
      fileName: source.fileName,
      byteSize: source.byteSize,
      parsedBy: source.parsedBy,
      text: source.text,
    },
    timeline: { fps: timeline.fps, frameCount: timeline.frameCount },
    recognizedCues: cues.map((cue) => ({
      id: cue.id,
      fromFrame: cue.fromFrame,
      toFrame: cue.toFrame,
      text: cue.heardText,
    })),
    finalCues: cues.map((cue) => ({ id: cue.id, text: cue.text })),
    insertions: [...insertions],
  }
}

export function analyzeBodyOf(input: {
  text: string
  timeline: { fps: number; frameCount: number }
  cues: readonly { id: string; fromFrame: number; toFrame: number; text: string }[]
}): ManuscriptAnalyzeBody {
  return {
    text: input.text,
    timeline: { fps: input.timeline.fps, frameCount: input.timeline.frameCount },
    recognizedCues: input.cues.map((cue) => ({
      id: cue.id,
      fromFrame: cue.fromFrame,
      toFrame: cue.toFrame,
      text: cue.text,
    })),
  }
}

export function timelineOfFrames(
  fps: number,
  frameCount: number,
): {
  fps: number
  frameCount: number
  durationSeconds: number
} {
  return { fps, frameCount, durationSeconds: secondsOf(frameCount, fps) }
}
