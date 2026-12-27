import {
  SOUND_CHANNELS,
  SOUND_LIMIT_CEILING,
  SOUND_VOICE_AWARE_TRIM_DB,
  SOUND_VOICE_TRIM_THRESHOLD_DB,
} from './constants.ts'
import { SoundError } from './errors.ts'
import { renderBuiltinSound } from './foley.ts'
import { renderMusic } from './music.ts'
import type {
  SoundCueRecord,
  SoundMixCueAnalysis,
  SoundMixResult,
  SoundShotMixAnalysis,
  SoundSnapshot,
  SoundTrackStats,
} from './types.ts'
import { round3 } from './values.ts'

const RMS_FLOOR_DB = -120
const PRESENT_DB = -100
const BLOCK_SAMPLES = 480
const DUCK_SMOOTHING = 0.35

type MixInput = {
  plan: SoundSnapshot
  voice: Float32Array
  externalTracks: ReadonlyMap<string, Float32Array>
}

type CuePlacement = {
  cue: SoundCueRecord
  source: Float32Array
  voice: Float32Array
  track: Float32Array
  plan: SoundSnapshot
  sampleRate: number
  mixLength: number
}

function dbOf(value: number): number {
  return value <= 1e-7 ? RMS_FLOOR_DB : round3(20 * Math.log10(value))
}

function statsOfTrack(
  track: Float32Array,
  startSample = 0,
  endSample = track.length / SOUND_CHANNELS,
): SoundTrackStats {
  const available = Math.floor(track.length / SOUND_CHANNELS)
  const start = Math.max(0, Math.min(available, Math.floor(startSample)))
  const end = Math.max(start, Math.min(available, Math.floor(endSample)))
  const count = end - start
  if (count === 0) return { present: false, rmsDb: RMS_FLOOR_DB, peakDb: RMS_FLOOR_DB, samples: 0 }
  let sum = 0
  let peak = 0
  for (let index = start * SOUND_CHANNELS; index < end * SOUND_CHANNELS; index++) {
    const value = track[index]!
    sum += value * value
    peak = Math.max(peak, Math.abs(value))
  }
  const rms = Math.sqrt(sum / (count * SOUND_CHANNELS))
  const rmsDb = dbOf(rms)
  return { present: rmsDb > PRESENT_DB, rmsDb, peakDb: dbOf(peak), samples: count }
}

function statsOfSum(tracks: readonly Float32Array[], sampleCount: number): SoundTrackStats {
  if (sampleCount === 0) return { present: false, rmsDb: RMS_FLOOR_DB, peakDb: RMS_FLOOR_DB, samples: 0 }
  let sum = 0
  let peak = 0
  for (let index = 0; index < sampleCount * SOUND_CHANNELS; index++) {
    let value = 0
    for (const track of tracks) value += track[index] ?? 0
    sum += value * value
    peak = Math.max(peak, Math.abs(value))
  }
  const rmsDb = dbOf(Math.sqrt(sum / (sampleCount * SOUND_CHANNELS)))
  return { present: rmsDb > PRESENT_DB, rmsDb, peakDb: dbOf(peak), samples: sampleCount }
}

function duckLevels(voice: Float32Array, sampleCount: number): Float32Array {
  const levels = new Float32Array(sampleCount)
  const voiceSamples = Math.floor(voice.length / SOUND_CHANNELS)
  let level = 0
  for (let start = 0; start < sampleCount; start += BLOCK_SAMPLES) {
    const end = Math.min(sampleCount, start + BLOCK_SAMPLES)
    const voiceEnd = Math.min(end, voiceSamples)
    const count = Math.max(0, voiceEnd - start)
    let rms = 0
    if (count > 0) {
      let sum = 0
      for (let index = start; index < voiceEnd; index++) {
        const left = voice[index * SOUND_CHANNELS]!
        const right = voice[index * SOUND_CHANNELS + 1]!
        sum += left * left + right * right
      }
      rms = Math.sqrt(sum / (count * SOUND_CHANNELS))
    }
    const target = rms > 0.01 ? 1 : 0
    level += (target - level) * DUCK_SMOOTHING
    for (let index = start; index < end; index++) levels[index] = level
  }
  return levels
}

function musicSource(plan: SoundSnapshot, tracks: MixInput['externalTracks']) {
  if (!plan.externalSounds.some((e) => e.actionId === 'music'))
    return renderMusic(plan.music.spec, plan.music.sampleRate, plan.music.samples)
  const source = tracks.get('music')
  if (!source?.length || source.length % SOUND_CHANNELS)
    throw new SoundError('SOUND_RENDER_FAILED', '替换配乐音轨不可用')
  const samples = plan.music.samples
  const target = new Float32Array(samples * SOUND_CHANNELS)
  const fade = plan.music.sampleRate * 0.02
  for (let i = 0; i < samples; i++) {
    const gain = Math.min(1, i / fade, (samples - i - 1) / fade)
    const offset = (i * 2) % source.length
    target[i * 2] = source[offset]! * gain
    target[i * 2 + 1] = source[offset + 1]! * gain
  }
  return target
}

function musicTrackOf(
  plan: SoundSnapshot,
  voice: Float32Array,
  mixLength: number,
  tracks: MixInput['externalTracks'],
): Float32Array {
  const raw = musicSource(plan, tracks)
  const track = new Float32Array(mixLength * SOUND_CHANNELS)
  const levels = duckLevels(voice, plan.music.samples)
  const spread = plan.music.duckGain - plan.music.baseGain
  for (let index = 0; index < plan.music.samples; index++) {
    const gain = plan.music.baseGain + spread * levels[index]!
    track[index * 2] = raw[index * 2]! * gain
    track[index * 2 + 1] = raw[index * 2 + 1]! * gain
  }
  return track
}

function voiceRmsAround(voice: Float32Array, startSample: number, sampleRate: number): number {
  const total = Math.floor(voice.length / SOUND_CHANNELS)
  const start = Math.max(0, Math.min(total, startSample))
  const end = Math.min(total, start + Math.round(0.1 * sampleRate))
  if (end <= start) return 0
  let sum = 0
  for (let index = start; index < end; index++) {
    const left = voice[index * 2]!
    const right = voice[index * 2 + 1]!
    sum += left * left + right * right
  }
  return Math.sqrt(sum / ((end - start) * SOUND_CHANNELS))
}

function sourceOfCue(
  cue: SoundCueRecord,
  externalTracks: ReadonlyMap<string, Float32Array>,
  sampleRate: number,
): Float32Array {
  if (cue.builtin) return renderBuiltinSound(cue.kind, sampleRate)
  const source = externalTracks.get(cue.actionId)
  if (!source || source.length === 0 || source.length % SOUND_CHANNELS !== 0) {
    throw new SoundError('SOUND_RENDER_FAILED', `缺少外部音效素材音频：${cue.actionId}`)
  }
  return source
}

function placeCue(input: CuePlacement): SoundMixCueAnalysis {
  const { cue, source, voice, track, plan, sampleRate, mixLength } = input
  const shot = plan.shots[cue.shotIndex]
  const voiceRms = voiceRmsAround(voice, cue.sampleStart, sampleRate)
  const threshold = 10 ** (SOUND_VOICE_TRIM_THRESHOLD_DB / 20)
  const localDuckDb = voiceRms > threshold ? SOUND_VOICE_AWARE_TRIM_DB : 0
  const appliedGainDb = round3(cue.gainDb - localDuckDb)
  const linearGain = 10 ** (appliedGainDb / 20)
  const sourceSamples = Math.floor(source.length / SOUND_CHANNELS)
  const shotEnd = shot ? Math.round((shot.toFrame * sampleRate) / plan.music.fps) : mixLength
  const available = Math.max(
    0,
    Math.min(sourceSamples, mixLength - cue.sampleStart, shotEnd - cue.sampleStart),
  )
  const fadeSamples = Math.max(
    1,
    Math.min(Math.round(cue.fadeSeconds * sampleRate), Math.floor(available / 2)),
  )
  for (let index = 0; index < available; index++) {
    const envelope = Math.min(1, (index + 1) / fadeSamples, (available - index) / fadeSamples)
    const gain = linearGain * envelope
    const target = (cue.sampleStart + index) * SOUND_CHANNELS
    track[target] = (track[target] ?? 0) + source[index * 2]! * gain
    track[target + 1] = (track[target + 1] ?? 0) + source[index * 2 + 1]! * gain
  }
  return {
    actionId: cue.actionId,
    shotIndex: cue.shotIndex,
    frame: cue.frame,
    sampleStart: cue.sampleStart,
    builtin: cue.builtin,
    source: cue.source,
    license: cue.license,
    gainDb: cue.gainDb,
    appliedGainDb,
    localDuckDb,
    renderedSamples: available,
  }
}

function foleyTrackOf(
  plan: SoundSnapshot,
  voice: Float32Array,
  externalTracks: ReadonlyMap<string, Float32Array>,
  mixLength: number,
): { track: Float32Array; cues: SoundMixCueAnalysis[] } {
  const track = new Float32Array(mixLength * SOUND_CHANNELS)
  const cues = plan.cues.map((cue) =>
    placeCue({
      cue,
      source: sourceOfCue(cue, externalTracks, plan.music.sampleRate),
      voice,
      track,
      plan,
      sampleRate: plan.music.sampleRate,
      mixLength,
    }),
  )
  return { track, cues }
}

function mixTracks(
  voice: Float32Array,
  music: Float32Array,
  foley: Float32Array,
  mixLength: number,
): {
  mixed: Float32Array
  limitedSamples: number
} {
  const mixed = new Float32Array(mixLength * SOUND_CHANNELS)
  const voiceSamples = Math.floor(voice.length / SOUND_CHANNELS)
  let limitedSamples = 0
  for (let index = 0; index < mixed.length; index++) {
    const voiceValue = index < voiceSamples * SOUND_CHANNELS ? voice[index]! : 0
    const sum = voiceValue + music[index]! + foley[index]!
    if (Math.abs(sum) > SOUND_LIMIT_CEILING) {
      limitedSamples++
      mixed[index] = Math.sign(sum) * SOUND_LIMIT_CEILING
    } else {
      mixed[index] = sum
    }
  }
  return { mixed, limitedSamples }
}

function shotStatsOf(
  plan: SoundSnapshot,
  tracks: {
    mixed: Float32Array
    voice: Float32Array
    music: Float32Array
    foley: Float32Array
  },
): SoundShotMixAnalysis[] {
  const rate = plan.music.sampleRate
  return plan.shots.map((shot) => {
    const startSample = Math.round((shot.fromFrame * rate) / plan.music.fps)
    const endSample = Math.min(
      tracks.mixed.length / SOUND_CHANNELS,
      Math.round((shot.toFrame * rate) / plan.music.fps),
    )
    return {
      index: shot.index,
      fromFrame: shot.fromFrame,
      toFrame: shot.toFrame,
      startSample,
      endSample,
      mix: statsOfTrack(tracks.mixed, startSample, endSample),
      voice: statsOfTrack(tracks.voice, startSample, endSample),
      music: statsOfTrack(tracks.music, startSample, endSample),
      foley: statsOfTrack(tracks.foley, startSample, endSample),
      cueCount: plan.cues.filter((cue) => cue.shotIndex === shot.index).length,
    }
  })
}

export function mixSound(input: MixInput): SoundMixResult {
  const { plan, voice, externalTracks } = input
  const voiceSamples = Math.floor(voice.length / SOUND_CHANNELS)
  if (voiceSamples === 0)
    throw new SoundError('SOUND_VOICE_MISSING', '源视频缺少口播音轨，无法保留完整口播。')
  const rate = plan.music.sampleRate
  const mixLength = Math.max(voiceSamples, plan.music.samples)
  const music = musicTrackOf(plan, voice, mixLength, externalTracks)
  const foley = foleyTrackOf(plan, voice, externalTracks, mixLength)
  const { mixed, limitedSamples } = mixTracks(voice, music, foley.track, mixLength)
  const voiceStats = statsOfTrack(voice)
  const musicStats = statsOfTrack(music, 0, plan.music.samples)
  const foleyStats = statsOfTrack(foley.track)
  const bedStats = statsOfSum([music, foley.track], mixLength)
  const mixStats = statsOfTrack(mixed)
  const shots = shotStatsOf(plan, { mixed, voice, music, foley: foley.track })
  return {
    mixed,
    shots,
    analysis: {
      sampleRate: rate,
      channels: SOUND_CHANNELS,
      voiceSamples,
      voice: voiceStats,
      music: musicStats,
      foley: foleyStats,
      bed: bedStats,
      mix: mixStats,
      voiceToBedDb: round3(voiceStats.rmsDb - bedStats.rmsDb),
      voicePreserved: voiceSamples > 0,
      voicePaddedSamples: Math.max(0, plan.music.samples - voiceSamples),
      limitedSamples,
      cues: foley.cues,
      shots,
    },
  }
}
