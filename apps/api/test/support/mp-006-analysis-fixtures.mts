type AnalysisFixtureOptions = {
  readonly silence?: Record<string, unknown>
  readonly voice?: Record<string, unknown>
  readonly normalized?: { readonly sampleRate: number; readonly channels: 1 | 2 }
}

function optionsOf(options: AnalysisFixtureOptions): {
  silence: Record<string, unknown>
  voice: Record<string, unknown>
  normalized: { sampleRate: number; channels: 1 | 2 }
} {
  return {
    silence: { noiseDb: -45, minDurationMs: 620, ...options.silence },
    voice: {
      frameMs: 20,
      energyDb: -40,
      minVoiceMs: 160,
      minSilenceMs: 250,
      padMs: 60,
      ...options.voice,
    },
    normalized: options.normalized ?? { sampleRate: 16000, channels: 1 },
  }
}

export function speechAnalysisEvidence(options: AnalysisFixtureOptions = {}): Record<string, unknown> {
  const { silence, voice, normalized } = optionsOf(options)
  const intervals = [
    { beginMs: 0, endMs: 1560 },
    { beginMs: 3940, endMs: 5500 },
  ]
  return {
    schemaVersion: '1.0',
    timeBase: 'milliseconds',
    audio: {
      original: { formatName: 'wav', sampleRate: 44100, channels: 2, durationMs: 6000 },
      normalized: { ...normalized, durationMs: 6000 },
    },
    silence: {
      ...silence,
      intervals: [{ beginMs: 1500, endMs: 4000 }],
      totalMs: 2500,
    },
    voice: { source: 'model', intervals, totalMs: 3120 },
    localVoice: { ...voice, intervals, totalMs: 3120 },
    voiceComparison: { overlapMs: 3120, cloudVoiceMs: 3120, localVoiceMs: 3120, consistent: true },
    speechRate: {
      value: 4.55,
      spokenCharacters: 15,
      effectiveMs: 3300,
      excludedPauseMs: 2200,
      wordCount: 5,
      timedWordCount: 5,
    },
    review: { required: false, reasons: [] },
  }
}

export function reviewAnalysisEvidence(options: AnalysisFixtureOptions = {}): Record<string, unknown> {
  const { silence, voice, normalized } = optionsOf(options)
  return {
    schemaVersion: '1.0',
    timeBase: 'milliseconds',
    audio: {
      original: { formatName: 'wav', sampleRate: 44100, channels: 2, durationMs: 2000 },
      normalized: { ...normalized, durationMs: 2000 },
    },
    silence: {
      ...silence,
      intervals: [{ beginMs: 0, endMs: 2000 }],
      totalMs: 2000,
    },
    voice: { source: 'model', intervals: [], totalMs: 0 },
    localVoice: { ...voice, intervals: [], totalMs: 0 },
    voiceComparison: { overlapMs: 0, cloudVoiceMs: 0, localVoiceMs: 0, consistent: true },
    speechRate: {
      value: null,
      spokenCharacters: 0,
      effectiveMs: null,
      excludedPauseMs: 0,
      wordCount: 0,
      timedWordCount: 0,
    },
    review: { required: true, reasons: ['no_valid_voice'] },
  }
}
