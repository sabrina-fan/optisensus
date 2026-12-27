import assert from 'node:assert/strict'
import type { renderMix } from './mp-vad-mix-fixture.mts'

type Signal = Float32Array
type Rendered = Awaited<ReturnType<typeof renderMix>>
export const db = (ratio: number) => 20 * Math.log10(Math.abs(ratio))
export const windowOf = (pcm: Signal, from: number, to: number) => pcm.subarray(from * 48, to * 48)
export function dot(a: Signal, b: Signal) {
  assert.equal(a.length, b.length)
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!
  return sum
}
export const rms = (x: Signal) => Math.sqrt(dot(x, x) / x.length)

// Local correlation around an independently known insertion time. A unique noise
// marker avoids identifying a neighbouring cycle as the correct onset.
export function locate(reference: Signal, observed: Signal, expectedMs: number) {
  let best = -Infinity
  let offset = 0
  const expected = expectedMs * 48
  for (
    let i = Math.max(0, expected - 96);
    i <= Math.min(observed.length - reference.length, expected + 96);
    i++
  ) {
    const score = dot(reference, observed.subarray(i, i + reference.length))
    if (score > best) {
      best = score
      offset = i
    }
  }
  const clip = observed.subarray(offset, offset + reference.length)
  return {
    atMs: offset / 48,
    correlation: best / Math.sqrt(dot(clip, clip) * dot(reference, reference)),
    gain: best / dot(reference, reference),
  }
}

export function verifyReplacement(result: Rendered, expected: [number, number]) {
  const { mix, bed, marker, scenes } = result
  assert.equal(mix.length, 288000)
  assert.equal(bed.length, mix.length)
  assert.equal(marker.length, 14400)
  assert.deepEqual(
    scenes.map((s) => s.audio?.rate),
    [1, 1],
  )
  assert.deepEqual(
    scenes.map((s) => s.audio?.delayMs),
    [expected[0], expected[1] - 3000],
  )
  const isolated = mix.map((value, i) => value - bed[i]!)
  const measured = expected.map((at) => locate(marker, isolated, at))
  for (const [i, { atMs, correlation, gain }] of measured.entries()) {
    assert.ok(Math.abs(atMs - expected[i]!) <= 1 / 48, JSON.stringify(measured))
    assert.ok(correlation > 0.99 && Math.abs(gain - Math.SQRT1_2) < 0.01, JSON.stringify(measured))
    isolated.fill(0, Math.max(0, atMs * 48 - 96), atMs * 48 + marker.length + 96)
  }
  assert.ok(
    isolated.every((x) => Math.abs(x) <= 1 / 32768),
    'extra signal outside replacement windows',
  )
  return measured
}

// At 48 kHz the 48 samples starting at each integer millisecond share one
// gain. Test the entire beginning and ending frames, including the last sample.
function frameError(reference: Signal, bed: Signal, ms: number, gain: number) {
  let peak = 0
  for (let i = ms * 48; i < (ms + 1) * 48; i++) {
    peak = Math.max(peak, Math.abs(reference[i]! * gain - bed[i]!))
  }
  return peak * 32768
}

export function verifyBed(reference: Signal, bed: Signal, windows: [number, number][], mono: boolean) {
  assert.equal(reference.length, bed.length)
  const volume = (mono ? Math.SQRT1_2 : 1) * 0.8
  const quiet = volume * 0.035
  const loud = volume * (windows.length ? 0.75 : 1)
  let peak = 0
  const transitions: number[] = []
  let previous = false
  for (let ms = 0; ms < 6000; ms++) {
    const active = windows.some(([start, end]) => ms >= start && ms <= end)
    const quietError = frameError(reference, bed, ms, quiet)
    const loudError = frameError(reference, bed, ms, loud)
    const error = active ? quietError : loudError
    assert.ok(error <= 3, ms + ' ms: unexpected gain, peak PCM16 error ' + error)
    const attenuated = quietError < loudError
    if (attenuated !== previous) transitions.push(ms)
    previous = attenuated
    peak = Math.max(peak, error)
  }
  return { peak, transitions }
}
