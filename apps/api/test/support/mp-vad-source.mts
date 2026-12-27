import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256Hex } from '../../src/popost/canonical.ts'
import { decode, type studio } from '../mp-vad-mix-fixture.mts'

type Room = Awaited<ReturnType<typeof studio>>
const hz = 48000
const tau = 2 * Math.PI
const frames = 6 * hz

// Original six-second pattern: soft struck partials over a moving low tone.
const notes = [311, 466, 392, 523, 349, 440, 587, 392, 415, 622, 466, 349]
function accompaniment(t: number) {
  const beat = Math.floor(t * 2)
  const age = t - beat / 2
  const attack = Math.min(1, age * 90)
  const phase = tau * notes[beat]! * age
  const bell = attack * Math.exp(-7 * age) * (Math.sin(phase) + 0.21 * Math.sin(phase * 2.01))
  return 0.052 * bell + 0.022 * Math.sin(tau * 117 * t + 0.35 * Math.sin(tau * t))
}

function impact(ms: number) {
  // Identical 12 ms ticks in speech and in the pause.
  const dt = ms < 2000 ? ms - 1120 : ms - 2190
  return dt >= 0 && dt < 12 ? 0.18 * Math.sin(tau * 1.73 * dt) * Math.exp(-dt / 4) : 0
}

function encode(room: Room, name: string, mono: Float32Array) {
  const path = join(room.workDir, name + '.wav')
  execFileSync(
    room.ctx.deps.ffmpegPath,
    [
      '-v',
      'error',
      '-f',
      'f32le',
      '-ar',
      String(hz),
      '-ac',
      '1',
      '-i',
      'pipe:0',
      '-af',
      'pan=stereo|c0=c0|c1=c0',
      '-c:a',
      'pcm_s16le',
      path,
    ],
    { input: mono, timeout: 8000 },
  )
  return path
}

// Only the supplied synthetic utterance may be used for the optional upload candidate.
function utterance(path: string) {
  assert.equal(
    sha256Hex(readFileSync(path)),
    '03813c26dcb08d75de0ee65a71043bdcd6d993a1d8822c1ee7fe4f0eb4f881d9',
  )
  const pcm = decode(path)
  const active = (v: number) => Math.abs(v) > 0.006
  return pcm.slice(pcm.findIndex(active), pcm.findLastIndex(active) + 1)
}

function phrase(seed: Float32Array, count: number) {
  // The interval is measured in samples, independent of any VAD estimate.
  const line = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const position = (i * (seed.length - 1)) / (count - 1)
    const k = Math.floor(position)
    const weight = position - k
    const sample = seed[k]! * (1 - weight) + (seed[k + 1] ?? seed[k]!) * weight
    line[i] = sample * 0.75 * Math.min(1, (i + 8) / 96, (count - i + 7) / 96)
  }
  return line
}

function syntheticPulse(t: number) {
  const phase = tau * 163 * t + 0.7 * Math.sin(tau * 4 * t)
  return (0.25 + 0.14 * Math.cos(tau * 3 * t)) * (Math.cos(phase) + 0.3 * Math.cos(3 * phase))
}

function backingMusic() {
  return Float32Array.from({ length: frames }, (_, i) => accompaniment(i / hz))
}

export function musicOnly(room: Room) {
  return encode(room, 'music', backingMusic())
}

export function score(room: Room, voiceFile?: string) {
  const music = backingMusic()
  const air = decode(room.generate('air', 'anoisesrc=r=48000:color=pink:seed=917:amplitude=0.07'))
  const effects = Float32Array.from({ length: frames }, (_, i) => impact(i / 48))
  const background = music.map((v, i) => v + air[i]! + effects[i]!)
  const seed = voiceFile
    ? utterance(voiceFile)
    : Float32Array.from({ length: hz }, (_, i) => syntheticPulse(i / hz))
  const voice = new Float32Array(frames)
  voice.set(phrase(seed, 1528 * 48), 100 * 48)
  voice.set(phrase(seed, 1592 * 48), 3108 * 48)
  const source = voice.map((v, i) => v + background[i]!)
  assert.ok(source.every((v) => Math.abs(v) < 0.98))
  return {
    music,
    air,
    effects,
    background,
    source: encode(room, 'source', source),
    stems: { voice: encode(room, 'speech', voice), background: encode(room, 'bed', background) },
  }
}
