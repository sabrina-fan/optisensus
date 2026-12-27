import type { SimSpeechRecord, SimSpeechState, SimSpeechSynthesisRecord } from './mp-006-simulator-types.mts'

type SimWord = {
  readonly index: number
  readonly text: string
  readonly punctuation: string
  readonly simplifiedText: string
  readonly simplifiedPunctuation: string
  readonly normalizedText: string
  readonly beginMs: number | null
  readonly endMs: number | null
  readonly timingGap: boolean
  readonly timingReason: string | null
  readonly confidence: number | null
}

type WordSpec = readonly [
  index: number,
  text: string,
  punctuation: string,
  simplifiedText: string,
  normalizedText: string,
  beginMs: number | null,
  endMs: number | null,
  timingReason: string | null,
  confidence: number | null,
]

function word(spec: WordSpec): SimWord {
  const [index, text, punctuation, simplifiedText, normalizedText, beginMs, endMs, timingReason, confidence] =
    spec
  return {
    index,
    text,
    punctuation,
    simplifiedText,
    simplifiedPunctuation: punctuation,
    normalizedText,
    beginMs,
    endMs,
    timingGap: timingReason !== null,
    timingReason,
    confidence,
  }
}

function simulatedTimeline(): Record<string, unknown> {
  const firstWords = [
    word([0, '今天', '', '今天', '今天', 0, 700, null, 0.99]),
    word([1, '天氣', '', '天气', '天气', 700, 1400, null, 0.98]),
    word([2, '很好', '，', '很好', '很好', 1400, 2400, null, 0.97]),
  ]
  const secondWords = [
    word([0, '今天', '', '今天', '今天', 6000, 6700, null, 0.97]),
    word([1, '天氣', '', '天气', '天气', null, null, 'missing_word_timing', null]),
    word([2, '很好', '，', '很好', '很好', 7400, 8400, null, 0.95]),
  ]
  const sentence = (
    index: number,
    beginMs: number,
    endMs: number,
    words: readonly SimWord[],
  ): Record<string, unknown> => ({
    index,
    text: '今天天氣很好，',
    simplifiedText: '今天天气很好，',
    normalizedText: '今天天气很好',
    beginMs,
    endMs,
    timingGap: false,
    timingReason: null,
    words,
  })
  return {
    schemaVersion: '1.0',
    text: '今天天氣很好，\n今天天氣很好，',
    simplifiedText: '今天天气很好，\n今天天气很好，',
    normalizedText: '今天天气很好今天天气很好',
    sentences: [sentence(0, 0, 2400, firstWords), sentence(1, 6000, 8400, secondWords)],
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

export function normalizedAudio(
  record: { readonly status: string; readonly source: SimSpeechRecord['source'] },
  durationPts = 8400,
): Record<string, unknown> | null {
  if (record.status === 'cancelled' || record.status === 'failed') return null
  return {
    versionId: 'av_sim_0001',
    format: 'wav',
    contentType: 'audio/wav',
    sha256: record.source.sha256,
    byteSize: Math.max(1, record.source.byteSize),
    durationPts,
    timeBaseNumerator: 1,
    timeBaseDenominator: 16000,
  }
}

export function speechView(record: SimSpeechRecord, state: SimSpeechState): Record<string, unknown> {
  const succeeded = record.status === 'succeeded'
  const withModel = succeeded || record.status === 'transcribing'
  return {
    transcriptionId: record.id,
    usageId: `usage_${record.id}`,
    status: record.status,
    cancelRequested: record.cancelRequested,
    purpose: record.purpose,
    profileKey: record.profileKey,
    parameters: record.parameters,
    source: {
      objectVersion: record.source.objectVersion,
      sha256: record.source.sha256,
      byteSize: record.source.byteSize,
    },
    normalization: {
      format: 'wav',
      sampleRate: record.normalization.sampleRate,
      channels: record.normalization.channels,
    },
    normalizedAudio: normalizedAudio(record, record.scenario?.durationPts ?? 8400),
    normalizationExecutionId: record.status === 'cancelled' ? null : 'run_sim_0001',
    modelInvocationId: withModel ? 'inv_sim_0001' : null,
    timeline: succeeded ? (record.scenario?.timeline ?? simulatedTimeline()) : null,
    error: record.error,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
    ...state.extra,
  }
}

export function speechSynthesisView(
  record: SimSpeechSynthesisRecord,
  state: SimSpeechState,
): Record<string, unknown> {
  return {
    synthesisId: record.id,
    ...(record.expectedModel && { expectedModel: record.expectedModel }),
    usageId: record.error ? null : `usage_${record.id}`,
    status: record.status,
    purpose: record.purpose,
    profileKey: record.profileKey,
    parameters: record.parameters,
    text: record.text,
    voice: record.voice,
    rate: record.rate,
    modelInvocationId: record.error ? null : 'inv_sim_synthesis_0001',
    audio: record.error
      ? null
      : {
          versionId: 'av_sim_synthesis_0001',
          format: 'wav',
          contentType: 'audio/wav',
          sha256: 'b'.repeat(64),
          byteSize: 32044,
          durationPts: 28800,
          timeBaseNumerator: 1,
          timeBaseDenominator: 24000,
          sampleRate: 24000,
          channels: 1,
          codec: 'pcm_s16le',
          ...state.synthesisAudio,
        },
    metering: {
      characters: record.characters,
      providerCharacters: record.error ? null : record.providerCharacters,
    },
    error: record.error,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
    ...state.extra,
  }
}
