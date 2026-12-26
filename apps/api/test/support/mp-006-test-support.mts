import assert from 'node:assert/strict'
import type { ApiResponse, RequestOptions } from './identity-http-client.mts'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'
import { assertNoInternalLeak } from './mp-005-test-support.mts'

type TimelineWord = {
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
}

type TimelineSentence = {
  index: number
  text: string
  simplifiedText: string
  normalizedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: string | null
  words: TimelineWord[]
}

export type SpeechTimeline = {
  schemaVersion: string
  text: string
  simplifiedText: string
  normalizedText: string
  sentences: TimelineSentence[]
  timingGaps: { sentenceIndex: number; wordIndex: number | null; reason: string; text: string }[]
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: boolean
}

export type SpeechTranscription = {
  transcriptionId: string
  usageId: string | null
  status: string
  cancelRequested: boolean
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
  source: { objectVersion: string; sha256: string; byteSize: number }
  normalization: { format: string; sampleRate: number; channels: number }
  normalizedAudio: Record<string, unknown> | null
  normalizationExecutionId: string | null
  modelInvocationId: string | null
  timeline: SpeechTimeline | null
  error: { code: string; retryable: boolean } | null
}

type SpeechResponse = { status: string; transcription: SpeechTranscription }

export type SpeechSynthesis = {
  synthesisId: string
  usageId: string | null
  status: string
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
  text: string
  voice: string
  rate: number
  modelInvocationId: string | null
  audio: {
    versionId: string
    format: string
    contentType: string
    sha256: string
    byteSize: number
    durationPts: number
    timeBaseNumerator: number
    timeBaseDenominator: number
    sampleRate: number
    channels: number
    codec: string
  } | null
  metering: { characters: number; providerCharacters: number | null }
  error: { code: string; retryable: boolean } | null
}

type SpeechSynthesisResponse = { status: string; synthesis: SpeechSynthesis }

export const sourceSha = 'a'.repeat(64)
export const sourceUrl = 'http://127.0.0.1:9/synthetic/source.wav'

export function speechPath(sc: ModelScenario, suffix = ''): string {
  const { workspaceId, workbench } = sc.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/speech/transcriptions${suffix}`
}

export function speechApi(
  harness: ModelHarness,
  sc: ModelScenario,
  suffix: string,
  options: RequestOptions = {},
): Promise<ApiResponse> {
  return harness.request(speechPath(sc, suffix), {
    cookie: sc.group.account.cookie,
    ...options,
  })
}

export function speechBody(
  key: string,
  overrides: {
    normalization?: Record<string, unknown>
    model?: Record<string, unknown>
    source?: Record<string, unknown>
  } = {},
): Record<string, unknown> {
  return {
    idempotencyKey: key,
    source: overrides.source ?? {
      readGrant: {
        url: sourceUrl,
        expiresAt: '2026-12-24T10:05:00.000Z',
        sha256: sourceSha,
        byteSize: 32078,
        objectVersion: 'src-synthetic-1',
      },
    },
    ...(overrides.normalization === undefined ? {} : { normalization: overrides.normalization }),
    model: overrides.model ?? {
      purpose: 'speech.transcribe',
      profileKey: 'transcription-default',
      parameters: { language_hints: ['zh'], punctuation: true },
    },
  }
}

export function speechOf(response: ApiResponse, expectedStatus: number): SpeechTranscription {
  assert.equal(response.status, expectedStatus, response.text)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = response.body as SpeechResponse
  assert.equal(body.status, 'ok')
  assert.ok(body.transcription)
  return body.transcription
}

export function assertApiError(response: ApiResponse, status: number, code: string, message: string): void {
  assert.equal(response.status, status, response.text)
  assert.deepEqual(response.body, { code, message })
  assertNoInternalLeak(response, 'synthetic-secret')
}

export function assertPreservedTimeline(timeline: SpeechTimeline | null): void {
  assert.ok(timeline)
  assert.equal(timeline.schemaVersion, '1.0')
  assert.equal(timeline.repeatedLinesPreserved, true)
  assert.equal(timeline.sentenceCount, 2)
  assert.equal(timeline.wordCount, 6)
  assert.equal(timeline.gapCount, 1)
  assert.deepEqual(
    timeline.sentences.map((sentence) => sentence.text),
    ['今天天氣很好，', '今天天氣很好，'],
  )
  assert.deepEqual(
    timeline.sentences.map((sentence) => sentence.simplifiedText),
    ['今天天气很好，', '今天天气很好，'],
  )
  assert.equal(timeline.text, '今天天氣很好，\n今天天氣很好，')
  assert.equal(timeline.normalizedText, '今天天气很好今天天气很好')
  assert.deepEqual(timeline.timingGaps, [
    { sentenceIndex: 1, wordIndex: 1, reason: 'missing_word_timing', text: '天氣' },
  ])
  const missingWord = timeline.sentences[1]?.words[1]
  assert.ok(missingWord)
  assert.equal(missingWord.text, '天氣')
  assert.equal(missingWord.beginMs, null)
  assert.equal(missingWord.endMs, null)
  assert.equal(missingWord.timingGap, true)
  assert.equal(missingWord.timingReason, 'missing_word_timing')
  assert.equal(missingWord.confidence, null)
  const punctuationWord = timeline.sentences[0]?.words[2]
  assert.ok(punctuationWord)
  assert.equal(punctuationWord.text, '很好')
  assert.equal(punctuationWord.punctuation, '，')
  assert.equal(punctuationWord.simplifiedPunctuation, '，')
  assert.equal(punctuationWord.normalizedText, '很好')
}

type SpeechAnalysisEvidence = {
  schemaVersion: string
  timeBase: string
  audio: {
    original: { formatName: string; sampleRate: number; channels: number; durationMs: number }
    normalized: { sampleRate: number; channels: number; durationMs: number }
  }
  silence: {
    noiseDb: number
    minDurationMs: number
    intervals: { beginMs: number; endMs: number }[]
    totalMs: number
  }
  voice: { source: string; intervals: { beginMs: number; endMs: number }[]; totalMs: number }
  localVoice: {
    frameMs: number
    energyDb: number
    minVoiceMs: number
    minSilenceMs: number
    padMs: number
    intervals: { beginMs: number; endMs: number }[]
    totalMs: number
  }
  voiceComparison: { overlapMs: number; cloudVoiceMs: number; localVoiceMs: number; consistent: boolean }
  speechRate: {
    value: number | null
    spokenCharacters: number
    effectiveMs: number | null
    excludedPauseMs: number
    wordCount: number
    timedWordCount: number
  }
  review: { required: boolean; reasons: string[] }
}

export type SpeechAnalysis = {
  analysisId: string
  usageId: string | null
  status: string
  cancelRequested: boolean
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
  source: { objectVersion: string; sha256: string; byteSize: number }
  normalization: { format: string; sampleRate: number; channels: number }
  analysisOptions: Record<string, unknown>
  normalizedAudio: Record<string, unknown> | null
  normalizationExecutionId: string | null
  modelInvocationId: string | null
  analysis: SpeechAnalysisEvidence | null
  error: { code: string; retryable: boolean } | null
}

type SpeechAnalysisResponse = { status: string; analysis: SpeechAnalysis }

function analysisPath(sc: ModelScenario, suffix = ''): string {
  const { workspaceId, workbench } = sc.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/speech/analyses${suffix}`
}

export function analysisApi(
  harness: ModelHarness,
  sc: ModelScenario,
  suffix: string,
  options: RequestOptions = {},
): Promise<ApiResponse> {
  return harness.request(analysisPath(sc, suffix), {
    cookie: sc.group.account.cookie,
    ...options,
  })
}

export function analysisBody(
  key: string,
  overrides: {
    normalization?: Record<string, unknown>
    model?: Record<string, unknown>
    source?: Record<string, unknown>
    analysis?: Record<string, unknown>
  } = {},
): Record<string, unknown> {
  const base = speechBody(key, {
    ...(overrides.normalization === undefined ? {} : { normalization: overrides.normalization }),
    ...(overrides.source === undefined ? {} : { source: overrides.source }),
    model: overrides.model ?? {
      purpose: 'speech.analyze',
      profileKey: 'analysis-default',
      parameters: { language_hints: ['zh'] },
    },
  })
  return overrides.analysis === undefined ? base : { ...base, analysis: overrides.analysis }
}

export function analysisOf(response: ApiResponse, expectedStatus: number): SpeechAnalysis {
  assert.equal(response.status, expectedStatus, response.text)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = response.body as SpeechAnalysisResponse
  assert.equal(body.status, 'ok')
  assert.ok(body.analysis)
  return body.analysis
}

export function synthesisPath(sc: ModelScenario, suffix = ''): string {
  const { workspaceId, workbench } = sc.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/speech/syntheses${suffix}`
}

export function synthesisApi(
  harness: ModelHarness,
  sc: ModelScenario,
  suffix: string,
  options: RequestOptions = {},
): Promise<ApiResponse> {
  return harness.request(synthesisPath(sc, suffix), {
    cookie: sc.group.account.cookie,
    ...options,
  })
}

export function synthesisBody(
  key: string,
  overrides: {
    text?: string
    voice?: string
    rate?: number
    model?: Record<string, unknown>
  } = {},
): Record<string, unknown> {
  return {
    idempotencyKey: key,
    synthesis: {
      text: overrides.text ?? '你好，欢迎使用语音合成。',
      voice: overrides.voice ?? 'authorized-voice-a',
      ...(overrides.rate === undefined ? {} : { rate: overrides.rate }),
    },
    model: overrides.model ?? {
      purpose: 'speech.synthesize',
      profileKey: 'synthesis-default',
      parameters: {},
    },
  }
}

export function synthesisOf(response: ApiResponse, expectedStatus: number): SpeechSynthesis {
  assert.equal(response.status, expectedStatus, response.text)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = response.body as SpeechSynthesisResponse
  assert.equal(body.status, 'ok')
  assert.ok(body.synthesis)
  return body.synthesis
}
