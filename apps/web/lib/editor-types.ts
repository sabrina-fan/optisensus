export type EditorAssetKind = 'image' | 'video'
type EditorEndMode = 'loop' | 'hold'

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

type EditorReplacement = {
  nodeId: string
  instance: string
  fromFrame: number
  toFrame: number
  asset: EditorAssetRef
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

type EditorSubtitle = {
  id: string
  fromFrame: number
  toFrame: number
  text: string
}

type EditorOriginalAudio = {
  trackId: string
  source: string
  assetId: string
  versionId: string
  fileName: string
  preserved: boolean
}

export type EditorSnapshot = {
  formatVersion: number
  source: {
    nodeId: string
    asset: EditorAssetRef
    width: number
    height: number
    fps: number
    frameCount: number
  }
  audio: EditorOriginalAudio
  replacements: EditorReplacement[]
  subtitles: EditorSubtitle[]
}

type EditorSummaryReplacement = {
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  assetId: string
  versionId: string
  name: string
  kind: EditorAssetKind
}

type EditorSummarySubtitle = {
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  text: string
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
  audio: EditorOriginalAudio
  replacementCount: number
  replacements: EditorSummaryReplacement[]
  subtitleCount: number
  subtitles: EditorSummarySubtitle[]
}

export type EditorPreviewSegment = {
  kind: 'source' | 'replacement'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  asset: EditorAssetRef
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

export type EditorPreview = {
  revision: number
  width: number
  height: number
  fps: number
  frameCount: number
  durationSeconds: number
  source: EditorAssetRef
  audio: EditorOriginalAudio
  subtitles: (EditorSummarySubtitle & { id: string })[]
  segments: EditorPreviewSegment[]
}

export type EditorRevisionDetail = {
  revision: number
  summary: EditorRevisionSummary
  snapshot: EditorSnapshot
  preview: EditorPreview
}

export type EditorState = {
  initialized: boolean
  currentRevision: number | null
  revisions: EditorRevisionSummary[]
  active: EditorRevisionDetail | null
}

export type DraftReplacementRow = {
  key: string
  assetId: string
  versionId: string
  fromFrame: number
  toFrame: number
}

export type DraftSubtitleRow = {
  key: string
  id?: string
  fromFrame: number
  toFrame: number
  text: string
}

export type EditorDraft = {
  replacements: DraftReplacementRow[]
  subtitles: DraftSubtitleRow[]
}

export type InitEditorForm = {
  sourceAssetId: string
  width: number
  height: number
  fps: number
  frameCount: number
  subtitles: DraftSubtitleRow[]
}
