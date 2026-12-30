import type {
  EditorPauseTrimRequest,
  EditorPauseTrimSnapshot,
  EditorPauseTrimSummary,
} from './pause-types.ts'

export type {
  EditorPauseTrimAnalysisRecord,
  EditorPauseTrimCutPoint,
  EditorPauseTrimEvidence,
  EditorPauseTrimOptions,
} from './pause-types.ts'

export const EDITOR_SOURCE_NODE = 'video-main'
export const EDITOR_SOURCE_INSTANCE = 'main'
export const EDITOR_AUDIO_TRACK = 'audio-original'
export const EDITOR_MAX_REPLACEMENTS = 200
export const EDITOR_MAX_SUBTITLES = 200
export const EDITOR_MAX_SUBTITLE_LENGTH = 500

export type EditorAssetKind = 'image' | 'video'
export type EditorEndMode = 'loop' | 'hold'

export type EditorAssetRef = {
  assetId: string
  versionId: string
  name: string
  kind: EditorAssetKind
  contentType: string
  fileName: string
  sha256: string
  byteSize: number
}

export type EditorReplacement = {
  nodeId: string
  instance: string
  fromFrame: number
  toFrame: number
  asset: EditorAssetRef
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

type EditorLayerLayout = {
  x: number
  y: number
  width: number
  height: number
}

export type EditorLayer = {
  nodeId: string
  instance: string
  kind: EditorAssetKind
  label: string
  fromFrame: number
  toFrame: number
  zIndex: number
  layout: EditorLayerLayout
}

export type EditorSubtitle = {
  id: string
  fromFrame: number
  toFrame: number
  text: string
}

type EditorOriginalAudio = {
  trackId: typeof EDITOR_AUDIO_TRACK
  source: 'original'
  assetId: string
  versionId: string
  fileName: string
  preserved: true
}

export type EditorSnapshot = {
  layers?: EditorLayer[]
  formatVersion: 1
  source: {
    nodeId: typeof EDITOR_SOURCE_NODE
    asset: EditorAssetRef
    width: number
    height: number
    fps: number
    frameCount: number
  }
  audio: EditorOriginalAudio
  replacements: EditorReplacement[]
  subtitles: EditorSubtitle[]
  pauseTrim?: EditorPauseTrimSnapshot
}

export type SubtitleInput = {
  id?: string
  fromFrame: number
  toFrame: number
  text: string
}

export type ReplacementInput = {
  nodeId?: string
  instance?: string
  fromFrame: number
  toFrame: number
  assetId: string
  versionId: string
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

export type InitTimelineInput = {
  width: number
  height: number
  fps: number
  frameCount: number
  subtitles: SubtitleInput[]
}

export type SaveTimelineInput = {
  replacements: ReplacementInput[]
  subtitles: SubtitleInput[]
}

export type InitEditorInput = InitTimelineInput & {
  source: { assetId: string; versionId: string }
  projectVersion?: number
}

export type SaveEditorInput = SaveTimelineInput & {
  expectedRevision: number
  projectVersion?: number
  pauseTrim?: EditorPauseTrimRequest
}

export type EditorScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type EditorSummaryReplacement = {
  nodeId?: string
  instance?: string
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  assetId: string
  versionId: string
  name: string
  kind: EditorAssetKind
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: 'hold' | 'loop'
}

type EditorSummarySubtitle = {
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  text: string
  outputFromFrame?: number
  outputToFrame?: number
  outputStartSeconds?: number
  outputEndSeconds?: number
}

export type EditorRevisionSummary = {
  revision: number
  kind: 'initial' | 'revision'
  description: string
  createdAt: string
  createdByUserId: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  source: { assetId: string; versionId: string; name: string; kind: EditorAssetKind }
  audio: {
    trackId: typeof EDITOR_AUDIO_TRACK
    source: 'original'
    assetId: string
    versionId: string
    fileName: string
    preserved: true
  }
  replacementCount: number
  replacements: EditorSummaryReplacement[]
  subtitleCount: number
  subtitles: EditorSummarySubtitle[]
  pauseTrim?: EditorPauseTrimSummary
}

export type EditorPreviewSegment = {
  kind: 'source' | 'replacement'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  asset: EditorAssetRef
  nodeId?: string
  instance?: string
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

export type EditorPreviewSubtitle = EditorSummarySubtitle & { id: string }

export type EditorPreview = {
  revision: number
  width: number
  height: number
  fps: number
  frameCount: number
  durationSeconds: number
  source: EditorAssetRef
  audio: EditorOriginalAudio
  subtitles: EditorPreviewSubtitle[]
  segments: EditorPreviewSegment[]
  pauseTrim?: EditorPauseTrimSummary
}

export type EditorRevisionDetail = {
  revision: number
  summary: EditorRevisionSummary
  snapshot: EditorSnapshot
  preview: EditorPreview
  layers: EditorLayer[]
}

export type EditorState = {
  initialized: boolean
  currentRevision: number | null
  revisions: EditorRevisionSummary[]
  active: EditorRevisionDetail | null
  layers?: EditorLayer[]
}

export type EditorRevisionRecord = {
  id: string
  scope: EditorScope
  revision: number
  snapshot: EditorSnapshot
  summary: EditorRevisionSummary
  createdByUserId: string
  createdAt: string
}
