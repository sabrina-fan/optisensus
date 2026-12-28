import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { decode, renderMix, studio } from './mp-vad-mix-fixture.mts'
import { dot, rms, verifyBed, verifyReplacement, windowOf } from './mp-vad-mix-signal.mts'

type Room = Awaited<ReturnType<typeof studio>>

function talker(room: Room, name: string, start: number, end: number, filter: string) {
  const path =
    process.env.MP_VAD_SAY === '1' ? join(room.workDir, name + '.aiff') : room.generate(name, filter)
  if (process.env.MP_VAD_SAY === '1') {
    const args =
      name === 'alice'
        ? ['Samantha', '-r', '168', 'The blue paper boat waits by the stone bridge.']
        : ['Daniel', '-r', '160', 'A small green light flashes beside the open gate.']
    execFileSync('/usr/bin/say', ['-o', path, '-v', ...args], { timeout: 8000 })
  }
  const dry = decode(path).subarray(0, (end - start) * 48)
  const peak = dry.reduce((p, x) => Math.max(p, Math.abs(x)), 0)
  assert.ok(peak > 0)
  const track = new Float32Array(288000)
  track.set(
    dry.map((x) => (x * 0.24) / peak),
    start * 48,
  )
  return track
}

function wav(room: Room, name: string, input: Float32Array) {
  const path = join(room.workDir, name + '.wav')
  execFileSync(
    room.ctx.deps.ffmpegPath,
    [
      '-v',
      'error',
      '-f',
      'f32le',
      '-ar',
      '48000',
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
    { input, timeout: 8000 },
  )
  return path
}

function scene(room: Room) {
  // Independent, gated glottal impulses through different vowel resonances.
  const alice = talker(
    room,
    'alice',
    400,
    2600,
    "aevalsrc='lt(mod(n,249),3)*lt(mod(t,0.37),0.31)':s=48000,bandpass=f=720:w=110:t=h",
  )
  const ben = talker(
    room,
    'ben',
    950,
    3600,
    "aevalsrc='lt(mod(n,406),4)*lt(mod(t,0.29),0.24)':s=48000,bandpass=f=430:w=90:t=h",
  )
  const noise = decode(room.generate('pink', 'anoisesrc=r=48000:color=pink:seed=941:amplitude=0.12'))
  const click = decode(room.generate('burst', 'anoisesrc=r=48000:seed=123:amplitude=0.28', 0.01))
  const fx = new Float32Array(noise.length)
  for (const ms of [1550, 4550]) fx.set(click, ms * 48)
  const voices = alice.map((x, i) => x + ben[i]!)
  const bed = noise.map((x, i) => x + fx[i]!)
  const source = wav(
    room,
    'mixed',
    voices.map((x, i) => x + bed[i]!),
  )
  const stems = { voice: wav(room, 'voices', voices), background: wav(room, 'ambient', bed) }
  return { source, stems, alice, ben, noise, fx }
}

// Project onto each reference after removing its correlations with the other sources.
function gain(output: Float32Array, target: Float32Array, others: Float32Array[]) {
  const basis: Float32Array[] = []
  for (const signal of [...others, target]) {
    let residual = signal
    for (const axis of basis) {
      const scale = dot(residual, axis) / dot(axis, axis)
      residual = residual.map((v, i) => v - scale * axis[i]!)
    }
    assert.ok(rms(residual) > 0.001)
    basis.push(residual)
  }
  const axis = basis.at(-1)!
  return dot(output, axis) / dot(target, axis)
}

function measure(track: Float32Array, parts: Float32Array[], start: number, expected: number[]) {
  const refs = parts.map((p) => windowOf(p, start, start + 900))
  const gains = refs.map((p) =>
    gain(
      windowOf(track, start, start + 900),
      p,
      refs.filter((x) => x !== p),
    ),
  )
  for (const [i, value] of gains.entries())
    assert.ok(Math.abs(value - expected[i]!) < 0.001, JSON.stringify(gains))
  return gains
}

export async function overlap(t: TestContext) {
  const room = await studio(t)
  const { source, stems, alice, ben, noise, fx } = scene(room)
  const segments = [
    { startMs: 400, endMs: 2600 },
    { startMs: 950, endMs: 3600 },
  ]
  const compatible = await renderMix(room, { source, segments })
  const separate = await renderMix(room, { source, segments, stems })
  verifyBed(decode(source), compatible.bed, [[400, 3600]], false)
  verifyBed(decode(stems.background), separate.bed, [], false)
  let simultaneousMs = 0
  for (let ms = 1100; ms < 2000; ms += 20) {
    if ([alice, ben].every((track) => rms(windowOf(track, ms, ms + 20)) > 0.001)) simultaneousMs += 20
  }
  assert.ok(simultaneousMs > 0)
  t.diagnostic(JSON.stringify({ simultaneousMs }))
  const active = [alice, ben, noise, fx]
  const pause = [noise, fx]
  for (const result of [compatible, separate]) {
    verifyReplacement(result, [400, 3000])
    assert.deepEqual(result.scenes[0]!.dub!.audit.vad?.coverage, [{ startMs: 400, endMs: 3600 }])
    const clean = result === separate
    const gains = measure(result.mix, active, 1100, clean ? [0, 0, 0.8, 0.8] : [0.028, 0.028, 0.028, 0.028])
    const quiet = measure(result.mix, pause, 4100, clean ? [0.8, 0.8] : [0.6, 0.6])
    t.diagnostic(
      JSON.stringify({ mode: clean ? 'separate' : 'compatible', gains, quiet, elapsedMs: result.elapsedMs }),
    )
  }
}
