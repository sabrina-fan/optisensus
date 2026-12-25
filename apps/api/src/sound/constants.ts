import type { SoundActionKind, SoundLicense, SoundMusicSpec, SoundProfile } from './types.ts'

export const SOUND_PROFILES: readonly SoundProfile[] = ['natural', 'soft', 'off']
const SOUND_LICENSES: readonly SoundLicense[] = ['CC0-1.0', 'CC-BY-4.0']
export const SOUND_MAX_EXTERNAL_SOUNDS = 40
export const SOUND_MAX_MUTED_SHOTS = 500
export const SOUND_MAX_SOURCE_LENGTH = 200
export const SOUND_MAX_AUTHOR_LENGTH = 120
const SOUND_SAMPLE_RATE = 48000
export const SOUND_CHANNELS = 2
export const SOUND_FADE_SECONDS = 0.015
export const SOUND_SOFT_PENALTY_DB = 5.5
export const SOUND_VOICE_AWARE_TRIM_DB = 2
export const SOUND_VOICE_TRIM_THRESHOLD_DB = -35
export const SOUND_LIMIT_CEILING = 0.98
export const SOUND_BASE_GAIN = 0.14
export const SOUND_DUCK_GAIN = 0.06
export const SOUND_TARGET_RMS_DB = -26
export const SOUND_MAX_ASSET_BYTES = 64 * 1024 * 1024
export const SOUND_MAX_OUTPUT_BYTES = 64 * 1024 * 1024

export const SOUND_PROFILE_LABELS: Readonly<Record<SoundProfile, string>> = {
  natural: '自动',
  soft: '轻柔',
  off: '关闭',
}

export const SOUND_ACTION_LABELS: Readonly<Record<SoundActionKind, string>> = {
  tap: '轻点',
  swipe: '滑动',
  pop: '弹出',
  chime: '提示音',
}

export const SOUND_ACTION_GAINS: Readonly<
  Record<SoundActionKind, { naturalGainDb: number; durationSeconds: number }>
> = {
  tap: { naturalGainDb: -9, durationSeconds: 0.16 },
  swipe: { naturalGainDb: -12, durationSeconds: 0.24 },
  pop: { naturalGainDb: -9, durationSeconds: 0.18 },
  chime: { naturalGainDb: -12, durationSeconds: 0.32 },
}

export const BUILTIN_SOUND_SOURCES: Readonly<
  Record<SoundActionKind, { source: string; author: string; license: SoundLicense }>
> = {
  tap: { source: 'builtin:synthetic-tap@1', author: 'Optisensus 洁净室合成', license: 'CC0-1.0' },
  swipe: { source: 'builtin:synthetic-swipe@1', author: 'Optisensus 洁净室合成', license: 'CC0-1.0' },
  pop: { source: 'builtin:synthetic-pop@1', author: 'Optisensus 洁净室合成', license: 'CC0-1.0' },
  chime: { source: 'builtin:synthetic-chime@1', author: 'Optisensus 洁净室合成', license: 'CC0-1.0' },
}

export const SOUND_MUSIC_SPEC: SoundMusicSpec = Object.freeze({
  formatVersion: 1,
  id: 'studio-calm',
  version: 1,
  title: '静光',
  bpm: 96,
  beatsPerBar: 4,
  beatsPerChord: 2,
  key: 'C',
  scale: 'major',
  progression: [0, 5, 3, 4],
  seed: 20261224,
  sampleRate: SOUND_SAMPLE_RATE,
  channels: SOUND_CHANNELS,
})

export function isSoundProfile(value: unknown): value is SoundProfile {
  return typeof value === 'string' && (SOUND_PROFILES as readonly string[]).includes(value)
}

export function isApprovedLicense(value: unknown): value is SoundLicense {
  return typeof value === 'string' && (SOUND_LICENSES as readonly string[]).includes(value)
}
