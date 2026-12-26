import type {
  ScriptDocumentView,
  ScriptDraftCorrection,
  ScriptDraftCorrectionSentence,
  ScriptDraftError,
  ScriptDraftOriginal,
  ScriptDraftSentence,
  ScriptDraftTimingGap,
  ScriptDraftView,
  ScriptDraftWord,
  ScriptPairingBoard,
  ScriptPairingCandidate,
  ScriptPairingChoice,
  ScriptPairingDecision,
  ScriptPairingDecisionStatus,
  ScriptPairingVideoView,
  ScriptSpeechModel,
} from './script-pairing-types.ts'

type RecordValue = Record<string, unknown>

const INVALID = '原片配稿响应异常'

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordOf(value: unknown, field: string): RecordValue {
  if (!isRecord(value)) throw new Error(`${INVALID}：${field}`)
  return value
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${INVALID}：${field}`)
  return value
}

function stringValue(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`${INVALID}：${field}`)
  return value
}

function nullableText(value: unknown, field: string): string | null {
  if (value === null) return null
  return text(value, field)
}

function finiteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${INVALID}：${field}`)
  return value
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value === null) return null
  return finiteNumber(value, field)
}

function bool(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${INVALID}：${field}`)
  return value
}

function integer(value: unknown, field: string): number {
  const parsed = finiteNumber(value, field)
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`${INVALID}：${field}`)
  return parsed
}

function textArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw new Error(`${INVALID}：${field}`)
  }
  return value as string[]
}

function listOf<T>(value: unknown, field: string, parse: (entry: RecordValue) => T): T[] {
  if (!Array.isArray(value)) throw new Error(`${INVALID}：${field}`)
  return value.map((entry) => parse(recordOf(entry, field)))
}

function choiceOf(value: unknown): ScriptPairingChoice {
  if (value === 'auto' || value === 'none' || value === 'script') return value
  throw new Error(`${INVALID}：choice`)
}

function formatOf(value: unknown): 'txt' | 'md' {
  if (value === 'txt' || value === 'md') return value
  throw new Error(`${INVALID}：format`)
}

function statusOf(value: unknown): ScriptPairingDecisionStatus {
  if (
    value === 'auto_matched' ||
    value === 'selected' ||
    value === 'none' ||
    value === 'ambiguous' ||
    value === 'missing'
  ) {
    return value
  }
  throw new Error(`${INVALID}：pairing.status`)
}

function draftStatusOf(value: unknown): ScriptDraftView['status'] {
  if (value === 'generating' || value === 'ready' || value === 'failed') return value
  throw new Error(`${INVALID}：draft.status`)
}

function parseCandidate(entry: RecordValue): ScriptPairingCandidate {
  return {
    scriptId: text(entry.scriptId, 'candidates.scriptId'),
    fileName: text(entry.fileName, 'candidates.fileName'),
    stem: text(entry.stem, 'candidates.stem'),
    format: formatOf(entry.format),
  }
}

function parseDecision(value: unknown): ScriptPairingDecision {
  const entry = recordOf(value, 'pairing')
  return {
    status: statusOf(entry.status),
    scriptId: nullableText(entry.scriptId, 'pairing.scriptId'),
    reason: text(entry.reason, 'pairing.reason'),
    candidates: listOf(entry.candidates, 'pairing.candidates', parseCandidate),
  }
}

function parseWord(entry: RecordValue): ScriptDraftWord {
  return {
    index: integer(entry.index, 'word.index'),
    text: stringValue(entry.text, 'word.text'),
    punctuation: stringValue(entry.punctuation, 'word.punctuation'),
    simplifiedText: stringValue(entry.simplifiedText, 'word.simplifiedText'),
    simplifiedPunctuation: stringValue(entry.simplifiedPunctuation, 'word.simplifiedPunctuation'),
    normalizedText: stringValue(entry.normalizedText, 'word.normalizedText'),
    beginMs: nullableNumber(entry.beginMs, 'word.beginMs'),
    endMs: nullableNumber(entry.endMs, 'word.endMs'),
    timingGap: bool(entry.timingGap, 'word.timingGap'),
    timingReason: nullableText(entry.timingReason, 'word.timingReason'),
    confidence: nullableNumber(entry.confidence, 'word.confidence'),
    reviewRequired: bool(entry.reviewRequired, 'word.reviewRequired'),
    reviewReasons: textArray(entry.reviewReasons, 'word.reviewReasons'),
  }
}

function parseSentence(entry: RecordValue): ScriptDraftSentence {
  return {
    index: integer(entry.index, 'sentence.index'),
    text: stringValue(entry.text, 'sentence.text'),
    simplifiedText: stringValue(entry.simplifiedText, 'sentence.simplifiedText'),
    normalizedText: stringValue(entry.normalizedText, 'sentence.normalizedText'),
    beginMs: nullableNumber(entry.beginMs, 'sentence.beginMs'),
    endMs: nullableNumber(entry.endMs, 'sentence.endMs'),
    timingGap: bool(entry.timingGap, 'sentence.timingGap'),
    timingReason: nullableText(entry.timingReason, 'sentence.timingReason'),
    words: listOf(entry.words, 'sentence.words', parseWord),
    reviewRequired: bool(entry.reviewRequired, 'sentence.reviewRequired'),
    reviewReasons: textArray(entry.reviewReasons, 'sentence.reviewReasons'),
  }
}

function parseGap(entry: RecordValue): ScriptDraftTimingGap {
  return {
    sentenceIndex: integer(entry.sentenceIndex, 'gap.sentenceIndex'),
    wordIndex: nullableNumber(entry.wordIndex, 'gap.wordIndex'),
    reason: text(entry.reason, 'gap.reason'),
    text: stringValue(entry.text, 'gap.text'),
  }
}

function parseOriginal(value: unknown): ScriptDraftOriginal | null {
  if (value === null) return null
  const entry = recordOf(value, 'draft.original')
  return {
    schemaVersion: text(entry.schemaVersion, 'original.schemaVersion'),
    text: stringValue(entry.text, 'original.text'),
    simplifiedText: stringValue(entry.simplifiedText, 'original.simplifiedText'),
    normalizedText: stringValue(entry.normalizedText, 'original.normalizedText'),
    sentences: listOf(entry.sentences, 'original.sentences', parseSentence),
    timingGaps: listOf(entry.timingGaps, 'original.timingGaps', parseGap),
    sentenceCount: integer(entry.sentenceCount, 'original.sentenceCount'),
    wordCount: integer(entry.wordCount, 'original.wordCount'),
    gapCount: integer(entry.gapCount, 'original.gapCount'),
    repeatedLinesPreserved: bool(entry.repeatedLinesPreserved, 'original.repeatedLinesPreserved'),
    reviewRequired: bool(entry.reviewRequired, 'original.reviewRequired'),
    reviewReasons: textArray(entry.reviewReasons, 'original.reviewReasons'),
  }
}

function parseCorrectionSentence(entry: RecordValue): ScriptDraftCorrectionSentence {
  return {
    index: integer(entry.index, 'correction.sentence.index'),
    text: text(entry.text, 'correction.sentence.text'),
  }
}

function parseCorrected(value: unknown): ScriptDraftCorrection | null {
  if (value === null) return null
  const entry = recordOf(value, 'draft.corrected')
  return {
    revision: integer(entry.revision, 'corrected.revision'),
    sentences: listOf(entry.sentences, 'corrected.sentences', parseCorrectionSentence),
    updatedAt: text(entry.updatedAt, 'corrected.updatedAt'),
    updatedByUserId: text(entry.updatedByUserId, 'corrected.updatedByUserId'),
  }
}

function parseDraftError(value: unknown): ScriptDraftError | null {
  if (value === null) return null
  const entry = recordOf(value, 'draft.error')
  return {
    code: text(entry.code, 'error.code'),
    message: text(entry.message, 'error.message'),
    retryable: bool(entry.retryable, 'error.retryable'),
  }
}

function parseModel(value: unknown): ScriptSpeechModel {
  const entry = recordOf(value, 'draft.model')
  return {
    purpose: text(entry.purpose, 'model.purpose'),
    profileKey: text(entry.profileKey, 'model.profileKey'),
    parameters: recordOf(entry.parameters, 'model.parameters'),
  }
}

function parseDraft(value: unknown): ScriptDraftView | null {
  if (value === null) return null
  const entry = recordOf(value, 'draft')
  return {
    videoId: text(entry.videoId, 'draft.videoId'),
    status: draftStatusOf(entry.status),
    transcriptionId: nullableText(entry.transcriptionId, 'draft.transcriptionId'),
    revision: integer(entry.revision, 'draft.revision'),
    model: parseModel(entry.model),
    error: parseDraftError(entry.error),
    original: parseOriginal(entry.original),
    corrected: parseCorrected(entry.corrected),
    reviewRequired: bool(entry.reviewRequired, 'draft.reviewRequired'),
    reviewReasons: textArray(entry.reviewReasons, 'draft.reviewReasons'),
    createdAt: text(entry.createdAt, 'draft.createdAt'),
    updatedAt: text(entry.updatedAt, 'draft.updatedAt'),
  }
}

function parseVideo(entry: RecordValue): ScriptPairingVideoView {
  return {
    videoId: text(entry.videoId, 'video.videoId'),
    fileName: text(entry.fileName, 'video.fileName'),
    stem: text(entry.stem, 'video.stem'),
    assetId: text(entry.assetId, 'video.assetId'),
    versionId: text(entry.versionId, 'video.versionId'),
    sha256: text(entry.sha256, 'video.sha256'),
    byteSize: integer(entry.byteSize, 'video.byteSize'),
    contentType: text(entry.contentType, 'video.contentType'),
    choice: choiceOf(entry.choice),
    scriptId: nullableText(entry.scriptId, 'video.scriptId'),
    pairing: parseDecision(entry.pairing),
    manuscript: entry.manuscript === null ? null : stringValue(entry.manuscript, 'video.manuscript'),
    draft: parseDraft(entry.draft),
    createdAt: text(entry.createdAt, 'video.createdAt'),
    updatedAt: text(entry.updatedAt, 'video.updatedAt'),
  }
}

function parseScript(entry: RecordValue): ScriptDocumentView {
  return {
    scriptId: text(entry.scriptId, 'script.scriptId'),
    fileName: text(entry.fileName, 'script.fileName'),
    stem: text(entry.stem, 'script.stem'),
    format: formatOf(entry.format),
    content: typeof entry.content === 'string' ? entry.content : '',
    sha256: text(entry.sha256, 'script.sha256'),
    byteSize: integer(entry.byteSize, 'script.byteSize'),
    createdAt: text(entry.createdAt, 'script.createdAt'),
    updatedAt: text(entry.updatedAt, 'script.updatedAt'),
  }
}

function parseUnmatched(entry: RecordValue): { scriptId: string; fileName: string } {
  return {
    scriptId: text(entry.scriptId, 'unmatched.scriptId'),
    fileName: text(entry.fileName, 'unmatched.fileName'),
  }
}

export function parseBoardPayload(payload: unknown): ScriptPairingBoard {
  const envelope = recordOf(payload, 'envelope')
  if (envelope.status !== 'ok') throw new Error(`${INVALID}：status`)
  const board = recordOf(envelope.board, 'board')
  return {
    videos: listOf(board.videos, 'board.videos', parseVideo),
    scripts: listOf(board.scripts, 'board.scripts', parseScript),
    unmatchedScripts: listOf(board.unmatchedScripts, 'board.unmatchedScripts', parseUnmatched),
  }
}
