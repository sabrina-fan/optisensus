export type ScriptPairingChoice = 'auto' | 'none' | 'script'

type ScriptFormat = 'txt' | 'md'

export type ScriptPairingDecisionStatus = 'auto_matched' | 'selected' | 'none' | 'ambiguous' | 'missing'

export type ScriptPairingCandidate = {
  scriptId: string
  fileName: string
  stem: string
  format: ScriptFormat
}

export type ScriptPairingDecision = {
  status: ScriptPairingDecisionStatus
  scriptId: string | null
  reason: string
  candidates: ScriptPairingCandidate[]
}

export type ScriptDraftWord = {
  index: number
  text: string
  punctuation: string
  simplifiedText: string
  simplifiedPunctuation: string
  normalizedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: string | null
  confidence: number | null
  reviewRequired: boolean
  reviewReasons: string[]
}

export type ScriptDraftSentence = {
  index: number
  text: string
  simplifiedText: string
  normalizedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: string | null
  words: ScriptDraftWord[]
  reviewRequired: boolean
  reviewReasons: string[]
}

export type ScriptDraftTimingGap = {
  sentenceIndex: number
  wordIndex: number | null
  reason: string
  text: string
}

export type ScriptDraftOriginal = {
  schemaVersion: string
  text: string
  simplifiedText: string
  normalizedText: string
  sentences: ScriptDraftSentence[]
  timingGaps: ScriptDraftTimingGap[]
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: boolean
  reviewRequired: boolean
  reviewReasons: string[]
}

export type ScriptDraftCorrectionSentence = { index: number; text: string }

export type ScriptDraftCorrection = {
  revision: number
  sentences: ScriptDraftCorrectionSentence[]
  updatedAt: string
  updatedByUserId: string
}

export type ScriptDraftError = {
  code: string
  message: string
  retryable: boolean
}

export type ScriptSpeechModel = {
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
}

export type ScriptDraftView = {
  videoId: string
  status: 'generating' | 'ready' | 'failed'
  transcriptionId: string | null
  revision: number
  model: ScriptSpeechModel
  error: ScriptDraftError | null
  original: ScriptDraftOriginal | null
  corrected: ScriptDraftCorrection | null
  reviewRequired: boolean
  reviewReasons: string[]
  createdAt: string
  updatedAt: string
}

export type ScriptPairingVideoView = {
  videoId: string
  fileName: string
  stem: string
  assetId: string
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  choice: ScriptPairingChoice
  scriptId: string | null
  pairing: ScriptPairingDecision
  manuscript: string | null
  draft: ScriptDraftView | null
  createdAt: string
  updatedAt: string
}

export type ScriptDocumentView = {
  scriptId: string
  fileName: string
  stem: string
  format: ScriptFormat
  content: string
  sha256: string
  byteSize: number
  createdAt: string
  updatedAt: string
}

export type ScriptPairingBoard = {
  videos: ScriptPairingVideoView[]
  scripts: ScriptDocumentView[]
  unmatchedScripts: { scriptId: string; fileName: string }[]
}
