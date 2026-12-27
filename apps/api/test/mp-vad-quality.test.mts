import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { sha256Hex } from '../src/popost/canonical.ts'
import { soundtrack } from '../src/popost/dub-media.ts'
import { mixAudio } from '../src/popost/video-encode.ts'
import { decode, renderMix, studio, verifyClock } from './mp-vad-mix-fixture.mts'
import { db, dot, rms, verifyBed, verifyReplacement, windowOf } from './mp-vad-mix-signal.mts'
import { musicOnly, score } from './support/mp-vad-source.mts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'

// A scripted 10 ms receipt for planning, not a measurement of the synthetic material.
const rounded = [
  { startMs: 100, endMs: 1630 },
  { startMs: 3110, endMs: 4700 },
]
const exact: [number, number][] = [
  [100, 1628],
  [3108, 4700],
]

async function originalWindows(plan: Awaited<ReturnType<typeof renderMix>>, source: string) {
  const { input, scenes } = plan
  const windows = exact.map(([startMs, endMs]) => ({ startMs, endMs }))
  const bed = await soundtrack(input, [source], 80, windows, 6)
  const first = scenes[0]!
  const voices = [{ ...first, dub: { ...first.dub!, bed } }, ...scenes.slice(1)]
  const path = await mixAudio({ voices, workDir: input.workDir, ctx: input.ctx }, '6')
  verifyClock(path, 48000, 2)
  return { ...plan, bed: decode(bed), mix: decode(path) }
}

type Sample = ReturnType<typeof score>
type Planned = Awaited<ReturnType<typeof renderMix>>
const localVoice = fileURLToPath(new URL('../../../.cache/real-vad/voice.aiff', import.meta.url))

function checkStem(sample: Sample) {
  const dry = decode(sample.stems.voice)
  const source = decode(sample.source)
  const backing = decode(sample.stems.background)
  for (const path of [sample.source, sample.stems.background, sample.stems.voice]) verifyClock(path, 48000, 2)
  // The source insertions are half-open. The compatible gain envelope includes the final ms.
  assert.equal(
    dry.findIndex((v) => v !== 0),
    4800,
  )
  assert.equal(
    dry.findLastIndex((v) => v !== 0),
    225599,
  )
  assert.notEqual(dry[78143], 0)
  assert.notEqual(dry[149184], 0)
  assert.equal(rms(windowOf(dry, 1628, 3108)), 0)
  for (const [a, b] of exact) assert.ok(rms(windowOf(dry, a, b)) > 0.01)
  const reconstruction = source.map((value, i) => value - dry[i]! - backing[i]!)
  assert.ok(reconstruction.every((v) => Math.abs(v) <= 1 / 32768))
  return { dry, source, backing }
}

// Measure the remaining dry voice after removing the known accompaniment.
// With the supplied clean stem this tests the mixer, not cloud separation quality.
function compareBeds(sample: Sample, fixed: Planned, separated: Planned) {
  const { dry, source, backing } = checkStem(sample)
  const clock = verifyBed(source, fixed.bed, exact, false)
  assert.deepEqual(clock.transitions, [100, 1629, 3108, 4701])
  assert.ok(clock.peak <= 1)
  verifyBed(backing, separated.bed, [], false)
  const speech = exact.map(([a, b]) => {
    const voice = windowOf(dry, a, b)
    const residual = (bed: Float32Array, scale: number) => {
      const withoutBed = windowOf(bed, a, b).map((v, i) => v - backing[a * 48 + i]! * scale)
      return rms(withoutBed) / rms(voice)
    }
    const compatible = residual(fixed.bed, 0.028)
    const ideal = residual(separated.bed, 0.8)
    assert.ok(Math.abs(compatible - 0.028) < 0.0001 && ideal < 0.001)
    return { ms: b - a, compatibleDb: db(compatible), idealFloorDb: db(ideal) }
  })
  return { clock, speech }
}

function compareBackground(sample: Sample, fixed: Planned, separated: Planned) {
  const dry = decode(sample.stems.voice)
  const retained = (signal: Float32Array, a: number, b: number) => {
    const ref = windowOf(signal, a, b)
    const project = (bed: Float32Array, other: Float32Array, scale: number) => {
      const isolated = windowOf(bed, a, b).map((v, i) => v - other[i + a * 48]! * scale)
      return dot(isolated, ref) / dot(ref, ref)
    }
    const other = sample.background.map((v, i) => v - signal[i]!)
    const scale = exact.some(([start, end]) => a >= start && b <= end) ? 0.028 : 0.6
    const compatible = project(
      fixed.bed,
      other.map((v, i) => v + dry[i]!),
      scale,
    )
    const separate = project(separated.bed, other, 0.8)
    assert.ok(Math.abs(compatible - scale) < 0.001 && Math.abs(separate - 0.8) < 0.001)
    return { compatible, separate }
  }
  return {
    underSpeech: retained(sample.music, 200, 1500),
    pause: retained(sample.music, 1800, 2900),
    secondPhrase: retained(sample.music, 3250, 4560),
    air: retained(sample.air, 500, 1200),
    tickInSpeech: retained(sample.effects, 1120, 1132),
    tickInPause: retained(sample.effects, 2190, 2202),
  }
}

async function comparePaths(room: Awaited<ReturnType<typeof studio>>, sample: Sample) {
  const { source, stems } = sample
  const plan = await renderMix(room, { source, segments: rounded })
  const measured = verifyBed(
    decode(source),
    plan.bed,
    [
      [100, 1630],
      [3110, 4700],
    ],
    false,
  )
  assert.deepEqual(measured.transitions, [100, 1631, 3110, 4701])
  const fixed = await originalWindows(plan, source)
  const separate = await renderMix(room, { source, segments: rounded, stems })
  const markers = [plan, fixed, separate].map((result) =>
    verifyReplacement(result, [100, 3110]).map((m) => m.atMs),
  )
  // The replacement overlaps both source phrases. Between them there is only the bed.
  for (const result of [plan, fixed, separate]) {
    assert.deepEqual(windowOf(result.mix, 1700, 3000), windowOf(result.bed, 1700, 3000))
    assert.ok(result.mix.every((value) => Math.abs(value) < 1))
  }
  const aligned = plan.mix.map((v, i) => v - plan.bed[i]!)
  const difference = separate.mix.map((v, i) => v - separate.bed[i]! - aligned[i]!)
  assert.ok(difference.every((v) => Math.abs(v) <= 2 / 32768))
  return {
    measured,
    markers,
    ...compareBeds(sample, fixed, separate),
    background: compareBackground(sample, fixed, separate),
    elapsedMs: { compatible: plan.elapsedMs, separate: separate.elapsedMs },
  }
}

test(
  'MP-VAD 原窗与模拟 10 ms 回执分开对照，两镜叠声下测连续伴奏、环境和瞬态',
  { timeout: 60000 },
  async (t) => {
    const room = await studio(t)
    t.diagnostic(JSON.stringify(await comparePaths(room, score(room))))
  },
)

test('MP-VAD 纯伴奏没有语音窗，叠加两镜新旁白后保留整段音乐包络', { timeout: 60000 }, async (t) => {
  const room = await studio(t)
  const musicFile = musicOnly(room)
  const plan = await renderMix(room, { source: musicFile, segments: [] })
  verifyReplacement(plan, [0, 3000])
  const music = decode(musicFile)
  verifyBed(music, plan.bed, [], false)
  for (let ms = 0; ms < 6000; ms += 50) {
    const input = rms(windowOf(music, ms, ms + 50))
    const output = rms(windowOf(plan.bed, ms, ms + 50))
    assert.ok(input > 0.01 && Math.abs(output / input - 0.8) < 0.001)
  }
})

test(
  'MP-VAD 本地合成语音精确双句 1528/1592 ms，输出待审核云端候选',
  { timeout: 60000, skip: existsSync(localVoice) ? false : '需要 .cache/real-vad/voice.aiff' },
  async (t) => {
    const room = await studio(t)
    const sample = score(room, localVoice)
    const evidence = await comparePaths(room, sample)
    const sha256 = sha256Hex(await readFile(sample.source))
    t.diagnostic(JSON.stringify({ sha256, ...evidence }))
    if (process.env.MP_VAD_WRITE_CANDIDATE === '1') {
      const dir = new URL('../../../.cache/mp-vad-quality/', import.meta.url)
      await mkdir(dir, { recursive: true })
      await copyFile(sample.source, new URL('candidate.wav', dir))
    }
  },
)

test(
  'MP-VAD 真实静音间隔和同轨两路叠声，第二路 150 ms 被第一路覆盖时只衰减一次',
  { timeout: 60000 },
  async (t) => {
    const room = await studio(t)
    const first = '0.18*sin(2*PI*200*t)*(between(n,4800,78143)+between(n,149184,225599))'
    const second = '0.13*sin(2*PI*360*t)*between(n,12000,19199)'
    const source = room.generate('overlap', "aevalsrc='" + first + '+' + second + "':s=48000")
    const segments = [rounded[0]!, { startMs: 250, endMs: 400 }, rounded[1]!]
    const result = await renderMix(room, { source, segments })
    assert.deepEqual(result.scenes[0]!.dub!.audit.vad?.coverage, rounded)
    verifyReplacement(result, [100, 3110])
    const original = decode(source)
    const fixed = await originalWindows(result, source)
    verifyBed(original, fixed.bed, exact, false)
    assert.equal(rms(windowOf(fixed.mix, 1628, 3108)), 0)
    // Each carrier completes an integer number of cycles over this 150 ms interval.
    const overlap = windowOf(fixed.bed, 250, 400)
    for (const [frequency, amplitude] of [
      [200, 0.18],
      [360, 0.13],
    ] as const) {
      const basis = overlap.map((_, i) => Math.sin((2 * Math.PI * frequency * i) / 48000))
      const gain = dot(overlap, basis) / dot(basis, basis) / amplitude
      assert.ok(Math.abs(gain - 0.028) < 0.0001)
      t.diagnostic(JSON.stringify({ frequency, gain }))
    }
  },
)
