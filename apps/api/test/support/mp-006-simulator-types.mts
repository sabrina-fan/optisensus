export type SimSpeechSource = {
  readonly url: string
  readonly expiresAt: string
  readonly sha256: string
  readonly byteSize: number
  readonly objectVersion: string
}

export type SimSpeechNormalization = {
  readonly sampleRate: number
  readonly channels: 1 | 2
}

export type SimSpeechRecord = {
  readonly id: string
  readonly ownerNamespace: string
  readonly actorId: string
  readonly idempotencyKey: string
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly source: SimSpeechSource
  readonly normalization: SimSpeechNormalization
  status: 'transcribing' | 'succeeded' | 'failed' | 'cancelled'
  cancelRequested: boolean
  error: { readonly code: string; readonly retryable: boolean } | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type SimAnalysisSilenceOptions = {
  readonly noiseDb: number
  readonly minDurationMs: number
}

export type SimAnalysisVoiceOptions = {
  readonly frameMs: number
  readonly energyDb: number
  readonly minVoiceMs: number
  readonly minSilenceMs: number
  readonly padMs: number
}

export type SimAnalysisOptions = {
  readonly silence: SimAnalysisSilenceOptions
  readonly voice: SimAnalysisVoiceOptions
}

export type SimAnalysisRecord = {
  readonly id: string
  readonly ownerNamespace: string
  readonly actorId: string
  readonly idempotencyKey: string
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly source: SimSpeechSource
  readonly normalization: SimSpeechNormalization
  readonly analysisOptions: SimAnalysisOptions
  status: 'normalizing' | 'succeeded' | 'cancelled'
  cancelRequested: boolean
  error: { readonly code: string; readonly retryable: boolean } | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type SimSpeechState = {
  readonly records: Map<string, SimSpeechRecord>
  readonly idempotency: Map<string, string>
  sequence: number
  extra: Record<string, unknown> | undefined
  readonly analyses: Map<string, SimAnalysisRecord>
  readonly analysisIdempotency: Map<string, string>
  analysisSequence: number
}
