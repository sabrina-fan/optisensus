export type SimSpeechSource = {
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
  status: 'normalizing' | 'transcribing' | 'succeeded' | 'failed' | 'cancelled'
  cancelRequested: boolean
  error: { readonly code: string; readonly retryable: boolean } | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
  scenario: SimSpeechScenario | undefined
  getCount: number
}

export type SimSpeechStatus = 'normalizing' | 'transcribing' | 'succeeded' | 'failed' | 'cancelled'

export type SimSpeechScenario = {
  readonly submitStatus?: SimSpeechStatus
  readonly steps?: readonly SimSpeechStatus[]
  readonly timeline?: unknown
  readonly durationPts?: number
  readonly error?: { readonly code: string; readonly retryable: boolean } | null
  readonly getFailure?: { readonly status: number; readonly code: string } | null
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

export type SimAnalysisStatus = 'normalizing' | 'analyzing' | 'succeeded' | 'failed' | 'cancelled'

export type SimAnalysisScenario = {
  readonly submitStatus?: SimAnalysisStatus
  readonly steps?: readonly SimAnalysisStatus[]
  readonly evidence?: Record<string, unknown>
  readonly durationMs?: number
  readonly analysisOptions?: {
    readonly silence?: { readonly noiseDb?: number; readonly minDurationMs?: number }
  }
  readonly error?: { readonly code: string; readonly retryable: boolean } | null
  readonly getFailure?: { readonly status: number; readonly code: string } | null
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
  status: SimAnalysisStatus
  cancelRequested: boolean
  error: { readonly code: string; readonly retryable: boolean } | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
  scenario: SimAnalysisScenario | undefined
  getCount: number
}

export type SimSpeechSynthesisRecord = {
  readonly expectedModel?: { modelId: string; configVersion: number }
  readonly id: string
  readonly ownerNamespace: string
  readonly actorId: string
  readonly idempotencyKey: string
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly text: string
  readonly voice: string
  readonly rate: number
  readonly characters: number
  readonly providerCharacters: number
  status: 'succeeded' | 'failed'
  readonly error: { code: 'MODEL_CONFIG_CHANGED'; retryable: false } | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt: string
}

export type SimSpeechState = {
  readonly records: Map<string, SimSpeechRecord>
  readonly idempotency: Map<string, string>
  readonly syntheses: Map<string, SimSpeechSynthesisRecord>
  readonly synthesisIdempotency: Map<string, string>
  sequence: number
  extra: Record<string, unknown> | undefined
  scenario: SimSpeechScenario | undefined
  synthesisAudio: Record<string, unknown> | undefined
  readonly analyses: Map<string, SimAnalysisRecord>
  readonly analysisIdempotency: Map<string, string>
  analysisSequence: number
  analysisOutcome?: 'speech' | 'review' | undefined
  analysisDelayMs: number
  analysisScenario: SimAnalysisScenario | undefined
}
