import type { Mp005Simulator } from './mp-005-simulator.mts'

export function wavBytes(frequency: number, seconds: number, rate = 16000): Buffer {
  const samples = Math.round(rate * seconds)
  const data = Buffer.alloc(samples * 2)
  for (let index = 0; index < samples; index += 1) {
    const envelope = 0.8 + 0.2 * Math.sin((2 * Math.PI * 2.5 * index) / rate)
    const sample = frequency > 0 ? Math.sin((2 * Math.PI * frequency * index) / rate) * 0.35 * envelope : 0
    data.writeInt16LE(Math.round(sample * 32767), index * 2)
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

export function timelineOf(text: string): Record<string, unknown> {
  const simplified = text
  const normalized = simplified.replace(/[^\u4e00-\u9fff]/gu, '')
  return {
    schemaVersion: '1.0',
    text,
    simplifiedText: simplified,
    normalizedText: normalized,
    sentences: [
      {
        index: 0,
        text,
        simplifiedText: simplified,
        normalizedText: normalized,
        beginMs: 0,
        endMs: 2000,
        timingGap: false,
        timingReason: null,
        words: [],
      },
    ],
    timingGaps: [],
    sentenceCount: 1,
    wordCount: 0,
    gapCount: 0,
    repeatedLinesPreserved: true,
  }
}

type EvidenceInput = {
  durationMs: number
  silence?: { noiseDb?: number; minDurationMs?: number; intervals?: { beginMs: number; endMs: number }[] }
}

export function analysisEvidence(input: EvidenceInput): Record<string, unknown> {
  const durationMs = input.durationMs
  const silenceIntervals = input.silence?.intervals ?? []
  const silenceTotal = silenceIntervals.reduce((sum, item) => sum + item.endMs - item.beginMs, 0)
  return {
    schemaVersion: '1.0',
    timeBase: 'milliseconds',
    audio: {
      original: { formatName: 'wav', sampleRate: 16000, channels: 1, durationMs },
      normalized: { sampleRate: 16000, channels: 1, durationMs },
    },
    silence: {
      noiseDb: input.silence?.noiseDb ?? -40,
      minDurationMs: input.silence?.minDurationMs ?? 1500,
      intervals: silenceIntervals,
      totalMs: silenceTotal,
    },
    voice: { source: 'model', intervals: [{ beginMs: 0, endMs: durationMs }], totalMs: durationMs },
    localVoice: {
      frameMs: 20,
      energyDb: -40,
      minVoiceMs: 160,
      minSilenceMs: 250,
      padMs: 60,
      intervals: [{ beginMs: 0, endMs: durationMs }],
      totalMs: durationMs,
    },
    voiceComparison: {
      overlapMs: durationMs,
      cloudVoiceMs: durationMs,
      localVoiceMs: durationMs,
      consistent: true,
    },
    speechRate: {
      value: null,
      spokenCharacters: 0,
      effectiveMs: null,
      excludedPauseMs: 0,
      wordCount: 0,
      timedWordCount: 0,
    },
    review: { required: false, reasons: [] },
  }
}

export function setReviewScenarios(
  simulator: Mp005Simulator,
  heard: string,
  options: {
    durationMs?: number
    silenceIntervals?: { beginMs: number; endMs: number }[]
    evidenceSilence?: { noiseDb: number; minDurationMs: number }
    echoSilence?: { noiseDb: number; minDurationMs: number }
    speechFailure?: { status: number; code: string }
  } = {},
): void {
  const durationMs = options.durationMs ?? 2400
  simulator.setSpeechScenario({
    timeline: timelineOf(heard),
    ...(options.speechFailure === undefined ? {} : { getFailure: options.speechFailure }),
  })
  const silence = {
    ...options.evidenceSilence,
    intervals: options.silenceIntervals ?? [],
  }
  simulator.setAnalysisScenario({
    durationMs,
    evidence: analysisEvidence({ durationMs, silence }),
    ...(options.echoSilence === undefined ? {} : { analysisOptions: { silence: options.echoSilence } }),
  })
}

export function resetReviewScenarios(simulator: Mp005Simulator): void {
  simulator.setSpeechScenario(undefined)
  simulator.setAnalysisScenario(undefined)
}
