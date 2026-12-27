import { speechAnalysisEvidence } from './mp-006-analysis-fixtures.mts'

export const sha = 'a'.repeat(64)

type WordTuple = readonly [
  index: number,
  textValue: string,
  punctuation: string,
  simplified: string,
  beginMs: number | null,
  endMs: number | null,
  timingReason: string | null,
  confidence: number | null,
]

function fixtureWord(spec: WordTuple): Record<string, unknown> {
  const [index, textValue, punctuation, simplified, beginMs, endMs, timingReason, confidence] = spec
  return {
    index,
    text: textValue,
    punctuation,
    simplifiedText: simplified,
    simplifiedPunctuation: punctuation,
    normalizedText: simplified,
    beginMs,
    endMs,
    timingGap: timingReason !== null,
    timingReason,
    confidence,
  }
}

function fixtureSentence(
  index: number,
  beginMs: number,
  endMs: number,
  words: unknown[],
): Record<string, unknown> {
  return {
    index,
    text: '今天天氣很好，',
    simplifiedText: '今天天气很好，',
    normalizedText: '今天天气很好',
    beginMs,
    endMs,
    timingGap: false,
    timingReason: null,
    words,
  }
}

function fixtureTimeline(): Record<string, unknown> {
  return {
    schemaVersion: '1.0',
    text: '今天天氣很好，\n今天天氣很好，',
    simplifiedText: '今天天气很好，\n今天天气很好，',
    normalizedText: '今天天气很好今天天气很好',
    sentences: [
      fixtureSentence(0, 0, 2400, [
        fixtureWord([0, '今天', '', '今天', 0, 700, null, 0.99]),
        fixtureWord([1, '天氣', '', '天气', 700, 1400, null, 0.98]),
        fixtureWord([2, '很好', '，', '很好', 1400, 2400, null, 0.97]),
      ]),
      fixtureSentence(1, 6000, 8400, [
        fixtureWord([0, '今天', '', '今天', 6000, 6700, null, 0.97]),
        fixtureWord([1, '天氣', '', '天气', null, null, 'missing_word_timing', null]),
        fixtureWord([2, '很好', '，', '很好', 7400, 8400, null, 0.95]),
      ]),
    ],
    timingGaps: [
      {
        sentenceIndex: 1,
        wordIndex: 1,
        reason: 'missing_word_timing',
        text: '天氣',
      },
    ],
    sentenceCount: 2,
    wordCount: 6,
    gapCount: 1,
    repeatedLinesPreserved: true,
  }
}

export function validTranscription(): Record<string, unknown> {
  return {
    transcriptionId: 'spc_test_001',
    usageId: 'usage_test_001',
    status: 'succeeded',
    cancelRequested: false,
    purpose: 'speech.transcribe',
    profileKey: 'transcription-default',
    parameters: { language_hints: ['zh'] },
    source: { objectVersion: 'src-1', sha256: sha, byteSize: 32078 },
    normalization: { format: 'wav', sampleRate: 16000, channels: 1 },
    normalizedAudio: {
      versionId: 'av_1',
      format: 'wav',
      contentType: 'audio/wav',
      sha256: sha,
      byteSize: 32206,
      durationPts: 8400,
      timeBaseNumerator: 1,
      timeBaseDenominator: 16000,
    },
    normalizationExecutionId: 'run_1',
    modelInvocationId: 'inv_1',
    timeline: fixtureTimeline(),
    error: null,
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:05.000Z',
    completedAt: '2026-12-24T10:00:05.000Z',
  }
}

export function responseWith(transcription: Record<string, unknown>): Record<string, unknown> {
  return { contractVersion: '0.5.0', traceId: 'trace-boundary-1', transcription }
}

export function validAnalysis(): Record<string, unknown> {
  return {
    analysisId: 'spa_test_001',
    usageId: 'usage_test_001',
    status: 'succeeded',
    cancelRequested: false,
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    parameters: { language_hints: ['zh'] },
    source: { objectVersion: 'src-1', sha256: sha, byteSize: 32078 },
    normalization: { format: 'wav', sampleRate: 16000, channels: 1 },
    analysisOptions: {
      silence: { noiseDb: -45, minDurationMs: 620 },
      voice: { frameMs: 20, energyDb: -40, minVoiceMs: 160, minSilenceMs: 250, padMs: 60 },
    },
    normalizedAudio: {
      versionId: 'av_1',
      format: 'wav',
      contentType: 'audio/wav',
      sha256: sha,
      byteSize: 192044,
      durationPts: 96000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 16000,
    },
    normalizationExecutionId: 'run_1',
    modelInvocationId: 'inv_1',
    analysis: speechAnalysisEvidence(),
    error: null,
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:05.000Z',
    completedAt: '2026-12-24T10:00:05.000Z',
  }
}

export function analysisResponseWith(analysis: Record<string, unknown>): Record<string, unknown> {
  return { contractVersion: '0.5.0', traceId: 'trace-boundary-1', analysis }
}

export function validSynthesis(): Record<string, unknown> {
  return {
    synthesisId: 'syn_test_001',
    usageId: 'usage_test_001',
    status: 'succeeded',
    purpose: 'speech.synthesize',
    profileKey: 'synthesis-default',
    parameters: {},
    text: '你好，世界',
    voice: 'authorized-voice-a',
    rate: 1.25,
    modelInvocationId: 'inv_1',
    audio: {
      versionId: 'av_tts_1',
      format: 'wav',
      contentType: 'audio/wav',
      sha256: sha,
      byteSize: 48044,
      durationPts: 19200,
      timeBaseNumerator: 1,
      timeBaseDenominator: 48000,
      sampleRate: 48000,
      channels: 2,
      codec: 'pcm_s16le',
    },
    metering: { characters: 5, providerCharacters: 5 },
    error: null,
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:01.000Z',
    completedAt: '2026-12-24T10:00:01.000Z',
  }
}

export function synthesisResponseWith(synthesis: Record<string, unknown>): Record<string, unknown> {
  return {
    contractVersion: Object.hasOwn(synthesis, 'expectedModel') ? '0.5.1' : '0.5.0',
    traceId: 'trace-boundary-1',
    synthesis,
  }
}
