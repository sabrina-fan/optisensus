export type ScriptPairingScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type ScriptPairingChoice = 'auto' | 'none' | 'script'

export type ScriptFormat = 'txt' | 'md'

export type ScriptPairingVideoRecord = {
  id: string
  scope: ScriptPairingScope
  assetId: string
  versionId: string
  fileName: string
  stem: string
  sha256: string
  byteSize: number
  contentType: string
  choice: ScriptPairingChoice
  scriptId: string | null
  manuscriptText: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type ScriptDocumentRecord = {
  id: string
  scope: ScriptPairingScope
  fileName: string
  stem: string
  format: ScriptFormat
  content: string
  sha256: string
  byteSize: number
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

type PairingResolutionStatus = 'auto_matched' | 'selected' | 'none' | 'ambiguous' | 'missing'

type PairingResolutionReason =
  | 'unique_match'
  | 'selected_script'
  | 'manual_none'
  | 'multiple_scripts'
  | 'multiple_videos'
  | 'no_same_stem_script'

type PairingCandidate = { id: string; stem: string }

export type PairingResolution = {
  status: PairingResolutionStatus
  scriptId: string | null
  reason: PairingResolutionReason
  candidates: PairingCandidate[]
}

export type DraftWord = {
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

export type DraftSentence = {
  index: number
  text: string
  simplifiedText: string
  normalizedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: string | null
  words: DraftWord[]
  reviewRequired: boolean
  reviewReasons: string[]
}

type DraftTimingGap = {
  sentenceIndex: number
  wordIndex: number | null
  reason: string
  text: string
}

export type DraftOriginal = {
  schemaVersion: '1.0'
  text: string
  simplifiedText: string
  normalizedText: string
  sentences: DraftSentence[]
  timingGaps: DraftTimingGap[]
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: boolean
  reviewRequired: boolean
  reviewReasons: string[]
}

export type DraftCorrection = {
  revision: number
  sentences: { index: number; text: string }[]
  updatedAt: string
  updatedByUserId: string
}

export type DraftStatus = 'generating' | 'ready' | 'failed'

export type DraftError = { code: string; message: string; retryable: boolean }

export type SpeechModelSelection = {
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
}

export type ScriptDraftRecord = {
  id: string
  scope: ScriptPairingScope
  videoId: string
  transcriptionId: string | null
  status: DraftStatus
  model: SpeechModelSelection
  original: DraftOriginal | null
  corrected: DraftCorrection | null
  revision: number
  error: DraftError | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}
