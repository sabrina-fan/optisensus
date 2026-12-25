import type { SoundMusicSpec } from './types.ts'

const SCALE_STEPS = [0, 2, 4, 5, 7, 9, 11] as const
const PAD_LEVEL = 0.093
const BASS_LEVEL = 0.15
const PLUCK_LEVEL = 0.075
const SHAKER_LEVEL = 0.012
const PEAK_TARGET = 0.8

function midiHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

function scaleSemitone(degree: number): number {
  const octave = Math.floor(degree / 7)
  const step = degree - octave * 7
  return octave * 12 + SCALE_STEPS[step]!
}

function chordTones(spec: SoundMusicSpec, time: number): number[] {
  const chordSeconds = (spec.beatsPerChord * 60) / spec.bpm
  const chordIndex = Math.floor(time / chordSeconds) % spec.progression.length
  const degree = spec.progression[chordIndex] ?? 0
  return [0, 2, 4].map((offset) => 60 + scaleSemitone(degree + offset))
}

function chordPhase(spec: SoundMusicSpec, time: number): { local: number; length: number } {
  const length = (spec.beatsPerChord * 60) / spec.bpm
  const local = time - Math.floor(time / length) * length
  return { local, length }
}

function padEnvelope(local: number, length: number): number {
  const attack = Math.min(1, local / 0.16)
  const release = Math.min(1, Math.max(0, (length - local) / 0.12))
  return attack * release
}

function padSample(spec: SoundMusicSpec, time: number): { left: number; right: number } {
  const tones = chordTones(spec, time)
  const { local, length } = chordPhase(spec, time)
  const envelope = padEnvelope(local, length) * PAD_LEVEL
  let left = 0
  let right = 0
  for (let index = 0; index < tones.length; index++) {
    const frequency = midiHz(tones[index]!)
    const wobble = 1 + 0.0015 * Math.sin(2 * Math.PI * 0.19 * time + index)
    const tone = Math.sin(2 * Math.PI * frequency * wobble * time)
    const pan = index === 0 ? 0.5 : index === 1 ? 0.35 : 0.15
    left += tone * (0.5 + pan * 0.5)
    right += tone * (0.5 + (1 - pan) * 0.5) * 0.94
  }
  return { left: left * envelope, right: right * envelope }
}

function bassSample(spec: SoundMusicSpec, time: number): number {
  const beat = 60 / spec.bpm
  const local = time - Math.floor(time / beat) * beat
  const chord = chordTones(spec, time)[0]!
  const envelope = Math.min(1, local / 0.02) * Math.exp(-local / 0.4) * BASS_LEVEL
  const frequency = midiHz(chord - 12)
  return (
    envelope * (Math.sin(2 * Math.PI * frequency * time) + 0.2 * Math.sin(4 * Math.PI * frequency * time))
  )
}

function pluckSample(spec: SoundMusicSpec, time: number): { value: number; pan: number } {
  const eighth = 30 / spec.bpm
  const step = Math.floor(time / eighth)
  const local = time - step * eighth
  const tones = chordTones(spec, time)
  const tone = tones[step % tones.length]! + 12
  const envelope = Math.min(1, local / 0.004) * Math.exp(-local / 0.14) * PLUCK_LEVEL
  const frequency = midiHz(tone)
  const value =
    envelope * (Math.sin(2 * Math.PI * frequency * time) + 0.3 * Math.sin(4 * Math.PI * frequency * time))
  return { value, pan: step % 2 === 0 ? 0.25 : 0.75 }
}

function hashNoise(seed: number, index: number): number {
  let value = Math.imul(index + seed, 0x85ebca6b) ^ Math.imul(seed, 0xc2b2ae35)
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d)
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39)
  return ((value ^ (value >>> 15)) >>> 0) / 2147483647.5 - 1
}

function shakerSample(spec: SoundMusicSpec, time: number, index: number): number {
  const eighth = 30 / spec.bpm
  const local = time - Math.floor(time / eighth) * eighth
  if (local > 0.03) return 0
  const envelope = Math.exp(-local / 0.008) * SHAKER_LEVEL
  return hashNoise(spec.seed, index) * envelope
}

function mixSample(spec: SoundMusicSpec, time: number, index: number): { left: number; right: number } {
  const pad = padSample(spec, time)
  const bass = bassSample(spec, time)
  const pluck = pluckSample(spec, time)
  const shaker = shakerSample(spec, time, index)
  return {
    left: pad.left + bass + pluck.value * (1 - pluck.pan * 0.5) + shaker,
    right: pad.right + bass + pluck.value * (0.5 + pluck.pan * 0.5) + shaker,
  }
}

export function renderMusic(spec: SoundMusicSpec, sampleRate: number, sampleCount: number): Float32Array {
  const output = new Float32Array(sampleCount * 2)
  const duration = sampleCount / sampleRate
  let peak = 0
  for (let index = 0; index < sampleCount; index++) {
    const time = index / sampleRate
    const sample = mixSample(spec, time, index)
    const fadeIn = Math.min(1, time / 0.08)
    const fadeOut = Math.min(1, Math.max(0, duration - time) / 0.08)
    const envelope = Math.min(fadeIn, fadeOut)
    const left = sample.left * envelope
    const right = sample.right * envelope
    output[index * 2] = left
    output[index * 2 + 1] = right
    peak = Math.max(peak, Math.abs(left), Math.abs(right))
  }
  const scale = peak > 0 ? PEAK_TARGET / peak : 1
  for (let index = 0; index < output.length; index++) output[index] = output[index]! * scale
  return output
}
