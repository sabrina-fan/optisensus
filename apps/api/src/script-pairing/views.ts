import { resolvePairing, unmatchedScripts } from './matching.ts'
import type { ScriptDocumentRecord, ScriptDraftRecord, ScriptPairingVideoRecord } from './types.ts'

function draftView(record: ScriptDraftRecord | undefined): Record<string, unknown> | null {
  if (record === undefined) return null
  return {
    videoId: record.videoId,
    status: record.status,
    transcriptionId: record.transcriptionId,
    revision: record.revision,
    model: record.model,
    error: record.error,
    original: record.original,
    corrected: record.corrected,
    reviewRequired: record.original?.reviewRequired ?? false,
    reviewReasons: record.original?.reviewReasons ?? [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function pairingViewOf(
  video: ScriptPairingVideoRecord,
  videos: readonly ScriptPairingVideoRecord[],
  documents: readonly ScriptDocumentRecord[],
): Record<string, unknown> {
  const resolution = resolvePairing(video, documents, videos)
  return {
    status: resolution.status,
    scriptId: resolution.scriptId,
    reason: resolution.reason,
    candidates: resolution.candidates.map((candidate) => {
      const document = documents.find((item) => item.id === candidate.id)
      return {
        scriptId: candidate.id,
        fileName: document?.fileName ?? '',
        stem: candidate.stem,
        format: document?.format ?? 'txt',
      }
    }),
  }
}

function videoView(
  video: ScriptPairingVideoRecord,
  videos: readonly ScriptPairingVideoRecord[],
  documents: readonly ScriptDocumentRecord[],
  draft: ScriptDraftRecord | undefined,
): Record<string, unknown> {
  return {
    videoId: video.id,
    fileName: video.fileName,
    stem: video.stem,
    assetId: video.assetId,
    versionId: video.versionId,
    sha256: video.sha256,
    byteSize: video.byteSize,
    contentType: video.contentType,
    choice: video.choice,
    scriptId: video.scriptId,
    pairing: pairingViewOf(video, videos, documents),
    manuscript: video.manuscriptText,
    draft: draftView(draft),
    createdAt: video.createdAt,
    updatedAt: video.updatedAt,
  }
}

function documentView(document: ScriptDocumentRecord): Record<string, unknown> {
  return {
    scriptId: document.id,
    fileName: document.fileName,
    stem: document.stem,
    format: document.format,
    content: document.content,
    sha256: document.sha256,
    byteSize: document.byteSize,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  }
}

export function boardView(input: {
  videos: readonly ScriptPairingVideoRecord[]
  documents: readonly ScriptDocumentRecord[]
  drafts: readonly ScriptDraftRecord[]
}): Record<string, unknown> {
  const draftsByVideo = new Map(input.drafts.map((draft) => [draft.videoId, draft]))
  const videos = input.videos.map((video) =>
    videoView(video, input.videos, input.documents, draftsByVideo.get(video.id)),
  )
  const scripts = input.documents.map(documentView)
  const unmatchedScriptsView = unmatchedScripts(input.videos, input.documents).map((document) => ({
    scriptId: document.id,
    fileName: document.fileName,
  }))
  return { videos, scripts, unmatchedScripts: unmatchedScriptsView }
}
