import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { sha256Hex } from '../src/popost/canonical.ts'
import { decode, renderMix, studio, verifyClock } from './mp-vad-mix-fixture.mts'
import { db, dot, locate, rms, verifyBed, verifyReplacement, windowOf } from './mp-vad-mix-signal.mts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
const dir = fileURLToPath(new URL('../../../.cache/real-vad/', import.meta.url))
const skip = existsSync(dir) ? false : 'requires local MP-VAD archive in .cache/real-vad'
const hashes = {
  'background.wav': 'a0f04cdd4f60216c9460e80df417440fa55674eca4315c41f845756b9e123073',
  'mixed.wav': 'cb02219b05d3e7e01b7676522a7570ddddaee0b10f5269abc9b9030ad621eb75',
  'narrate-0.wav': 'add0c3e5e62e9f172166b5de7687415d68e9cb3cf03e86eef878a4cf78028801',
  'narrate-1.wav': '58ee9f89fbb298c8ec737f9d83b1b2518563f19aa5f4c9201166c898323a87d7',
  'narrate-2.wav': 'f8ab79e9683d822b4ec0c185225ac32103db0989c6ca5fd4924b8b9f14abbb4c',
  'voice.aiff': '03813c26dcb08d75de0ee65a71043bdcd6d993a1d8822c1ee7fe4f0eb4f881d9',
  'voice.wav': 'aacb49689a07a39779aadc9abaa397305abe57b93092561041553d0b0483c54d',
}
function archive(name: keyof typeof hashes) {
  const path = join(dir, name)
  assert.equal(sha256Hex(readFileSync(path)), hashes[name], name)
  if (name !== 'voice.aiff') verifyClock(path, name === 'mixed.wav' ? 16000 : 44100)
  return path
}
const segments = [
  { startMs: 10, endMs: 1440 },
  { startMs: 3050, endMs: 4400 },
]
const starts = [100, 3108]

// Only the in-phase component matching the inserted AIFF is measured here.
// The energy of the background alone is not a speech intelligibility score.
function leakage(track: Float32Array, source: Float32Array, dry: Float32Array) {
  return starts.map((ms) => {
    const clip = (x: Float32Array) => x.subarray(ms * 48, ms * 48 + dry.length)
    return db(dot(clip(track), dry) / dot(clip(source), dry))
  })
}

function noiseLevel(track: Float32Array, source: Float32Array) {
  const pauses = [
    [1700, 2900],
    [4700, 5900],
  ] as const
  return pauses.map(([a, b]) => db(rms(windowOf(track, a, b)) / rms(windowOf(source, a, b))))
}

test(
  'MP-VAD Audio 归档双轨与兼容路径分别进入两镜实际混音，测量原声残留、背景损失和替换延迟',
  { skip, timeout: 60000 },
  async (t) => {
    const room = await studio(t)
    const source = archive('mixed.wav')
    const stems = { voice: archive('voice.wav'), background: archive('background.wav') }
    const original = decode(source)
    const dry = decode(archive('voice.aiff'))
    const voice = decode(stems.voice)
    const background = decode(stems.background)
    for (const ms of starts) {
      for (const signal of [original, voice]) {
        const peak = locate(dry, signal, ms)
        assert.equal(peak.atMs, ms)
        assert.ok(peak.correlation > 0.99)
      }
    }
    const noise = locate(windowOf(original, 1700, 2900), background, 1700)
    assert.equal(noise.atMs, 1700)
    assert.ok(noise.correlation > 0.99)
    // Sample-specific checks on these pinned files, not release thresholds for other material.
    const rawLeak = leakage(background, original, dry)
    assert.ok(rawLeak.every((d) => d < -45))
    t.diagnostic(JSON.stringify({ rawLeak, noise, noiseDb: noiseLevel(background, original) }))
    for (const separate of [false, true]) {
      const result = await renderMix(room, { source, segments, ...(separate ? { stems } : {}) })
      const marker = verifyReplacement(result, [10, 3050])
      const error = verifyBed(
        separate ? background : original,
        result.bed,
        separate
          ? []
          : [
              [10, 1440],
              [3050, 4400],
            ],
        true,
      )
      assert.deepEqual(error.transitions, separate ? [] : [10, 1441, 3050, 4401])
      const speechDb = leakage(result.bed, original, dry)
      const noiseDb = noiseLevel(result.bed, original)
      t.diagnostic(
        JSON.stringify({ separate, speechDb, noiseDb, marker, error, elapsedMs: result.elapsedMs }),
      )
      assert.ok(
        speechDb.every((d) => (separate ? d < -50 : Math.abs(d - db(0.035 * 0.8 * Math.SQRT1_2)) < 0.1)),
      )
      assert.ok(noiseDb.every((d) => Math.abs(d - db(separate ? 0.4 : 0.6 * Math.SQRT1_2)) < 0.1))
    }
  },
)

test('MP-VAD Narrate 仅诊断三轨，分别报告同相残留，不作为正式回执', { skip, timeout: 15000 }, (t) => {
  const original = decode(archive('mixed.wav'))
  const dry = decode(archive('voice.aiff'))
  for (const name of ['narrate-0.wav', 'narrate-1.wav', 'narrate-2.wav'] as const) {
    const signal = decode(archive(name))
    assert.equal(signal.length, original.length)
    assert.ok(rms(signal) > 0)
    t.diagnostic(
      JSON.stringify({
        name,
        speechDb: leakage(signal, original, dry),
        noiseDb: noiseLevel(signal, original).map((value) => (Number.isFinite(value) ? value : 'silent')),
      }),
    )
  }
})
