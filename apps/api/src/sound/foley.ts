import { SOUND_ACTION_GAINS } from './constants.ts'
import type { SoundActionKind } from './types.ts'

const FOLEY_PEAK = 0.8

function noiseAt(seed: number, index: number): number {
  let value = Math.imul(index + seed, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca77)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return ((value ^ (value >>> 16)) >>> 0) / 2147483647.5 - 1
}

function tapValue(time: number, index: number): number {
  const attack = Math.min(1, time / 0.002)
  const body = Math.sin(2 * Math.PI * (820 * Math.exp(-time * 16) + 240) * time)
  const click = noiseAt(11, index) * Math.exp(-time * 85)
  return attack * (0.55 * body * Math.exp(-time * 34) + 0.45 * click)
}

function swipeValue(time: number, duration: number, index: number): number {
  const phase = time / duration
  const envelope = Math.sin(Math.PI * Math.min(1, phase)) ** 1.4
  const sweep = Math.sin(2 * Math.PI * (260 + 1250 * phase) * time)
  const air = noiseAt(23, index) * (1 - 0.85 * phase)
  return envelope * (0.5 * sweep + 0.4 * air)
}

function popValue(time: number, index: number): number {
  const attack = Math.min(1, time / 0.002)
  const sweep = Math.sin(2 * Math.PI * (520 * Math.exp(-time * 14) + 150) * time)
  const click = noiseAt(37, index) * Math.exp(-time * 110)
  return attack * (0.7 * sweep * Math.exp(-time * 22) + 0.3 * click)
}

function chimeValue(time: number, index: number): number {
  const attack = Math.min(1, time / 0.004)
  const envelope = attack * Math.exp(-time * 8.5)
  const tone =
    0.55 * Math.sin(2 * Math.PI * 880 * time) +
    0.3 * Math.sin(2 * Math.PI * 1320 * time) +
    0.15 * Math.sin(2 * Math.PI * 1760 * time)
  const sparkle = 0.08 * noiseAt(53, index) * Math.exp(-time * 45)
  return envelope * (tone + sparkle)
}

function sampleValue(kind: SoundActionKind, time: number, duration: number, index: number): number {
  if (kind === 'tap') return tapValue(time, index)
  if (kind === 'swipe') return swipeValue(time, duration, index)
  if (kind === 'pop') return popValue(time, index)
  return chimeValue(time, index)
}

export function renderBuiltinSound(kind: SoundActionKind, sampleRate: number): Float32Array {
  const duration = SOUND_ACTION_GAINS[kind].durationSeconds
  const sampleCount = Math.max(1, Math.round(duration * sampleRate))
  const output = new Float32Array(sampleCount * 2)
  let peak = 0
  for (let index = 0; index < sampleCount; index++) {
    const time = index / sampleRate
    const value = sampleValue(kind, time, duration, index)
    const fadeOut = Math.min(1, Math.max(0, (duration - time) / 0.015))
    const left = value * fadeOut
    const right = left * 0.94
    output[index * 2] = left
    output[index * 2 + 1] = right
    peak = Math.max(peak, Math.abs(left), Math.abs(right))
  }
  const scale = peak > 0 ? FOLEY_PEAK / peak : 1
  for (let index = 0; index < output.length; index++) output[index] = output[index]! * scale
  return output
}
