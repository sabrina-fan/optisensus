import assert from 'node:assert/strict'
import { test } from 'node:test'
import { overlap } from './mp-vad-mix-talkers.mts'
import { recoverTracks, recoverTimeout } from './mp-vad-mix-recovery.mts'
import { decode, renderMix, studio } from './mp-vad-mix-fixture.mts'
import { rms, verifyBed, verifyReplacement, windowOf } from './mp-vad-mix-signal.mts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'

// Scripted responses isolate mixer behaviour. These signals do not measure detector recall.
test('MP-VAD 跨镜重叠与短句下，持续低频背景和两次 5 ms 瞬态按所选路径混合', { timeout: 60000 }, async (t) => {
  const room = await studio(t)
  const clicks = '(between(t,2.51,2.515)+between(t,4.63,4.635))*0.32*sin(2*PI*1600*t)'
  const background = '0.012*sin(2*PI*83*t)+' + clicks
  const pulses = '0.18*(between(t,2.47,2.59)+between(t,2.92,3.12))*sin(2*PI*257*t)'
  const signal = (name: string, expression: string) =>
    room.generate(name, "aevalsrc='" + expression + "':s=48000")
  const source = signal('original', background + '+' + pulses)
  const stems = { voice: signal('pulses', pulses), background: signal('hum', background) }
  const segments = [
    { startMs: 2450, endMs: 3000 },
    { startMs: 2930, endMs: 3480 },
  ]
  const compatible = await renderMix(room, { source, segments })
  const separate = await renderMix(room, { source, segments, stems })
  const originalMix = decode(source)
  const backgroundPcm = decode(stems.background)
  const measured = verifyBed(originalMix, compatible.bed, [[2450, 3480]], false)
  assert.deepEqual(measured.transitions, [2450, 3481])
  t.diagnostic(JSON.stringify({ requested: [2450, 3480], measured }))
  verifyBed(backgroundPcm, separate.bed, [], false)
  for (const output of [compatible, separate]) {
    verifyReplacement(output, [2450, 3000])
    assert.deepEqual(output.scenes[0]!.dub!.audit.vad?.coverage, [{ startMs: 2450, endMs: 3480 }])
  }
  const level = (track: Float32Array, ms: number) => rms(windowOf(track, ms, ms + 5))
  for (const ms of [2510, 4630]) {
    const original = level(backgroundPcm, ms)
    const retained = level(separate.bed, ms) / original
    assert.ok(original > 0.2 && Math.abs(retained - 0.8) < 0.001)
    t.diagnostic(JSON.stringify({ ms, retained, compatibleRms: level(compatible.bed, ms) }))
  }
  // A 120 ms pulse falls wholly within the first interval. No bleed back into the separated bed.
  assert.ok(rms(windowOf(originalMix, 2470, 2500)) > 0.1)
  assert.ok(rms(windowOf(separate.bed, 2470, 2500)) < 0.01)
})

test('MP-VAD 纯噪声误报只影响指定区间，空区间和误报都能叠加新旁白', { timeout: 60000 }, async (t) => {
  const room = await studio(t)
  const source = room.generate('noise', 'anoisesrc=r=48000:color=pink:seed=491:amplitude=0.25')
  const noise = decode(source)
  const clear = await renderMix(room, { source, segments: [] })
  verifyBed(noise, clear.bed, [], false)
  verifyReplacement(clear, [0, 3000])
  const falsePositive = await renderMix(room, { source, segments: [{ startMs: 440, endMs: 940 }] })
  verifyReplacement(falsePositive, [440, 3000])
  verifyBed(noise, falsePositive.bed, [[440, 940]], false)
  assert.ok(rms(windowOf(noise, 440, 940)) > 0.01)
})

test('MP-VAD 静音有轨且无区间，两镜仅输出新配音，没有首尾或跨镜残响', { timeout: 60000 }, async (t) => {
  const room = await studio(t)
  const source = room.generate('silence', 'anullsrc=r=48000:cl=mono')
  const result = await renderMix(room, { source, segments: [] })
  assert.equal(rms(result.bed), 0)
  verifyReplacement(result, [0, 3000])
  assert.equal(rms(windowOf(result.mix, 301, 3000)), 0)
  assert.equal(rms(windowOf(result.mix, 3301, 6000)), 0)
})

test(
  'MP-VAD 44.1 kHz 转 48 kHz 后按零起点毫秒帧衰减，首段、中段和末段均含终点',
  { timeout: 60000 },
  async (t) => {
    const room = await studio(t)
    const source = room.generate('clock', 'anoisesrc=r=44100:color=white:seed=103:amplitude=0.3')
    const windows: [number, number][] = [
      [0, 510],
      [2450, 2560],
      [3260, 3610],
      [5890, 6000],
    ]
    const segments = windows.map(([startMs, endMs]) => ({ startMs, endMs }))
    const { bed } = await renderMix(room, { source, segments })
    const clock = verifyBed(decode(source), bed, windows, false)
    assert.deepEqual(clock.transitions, [0, 511, 2450, 2561, 3260, 3611, 5890])
    t.diagnostic(JSON.stringify(clock))
  },
)

test('MP-VAD 两人叠声分别量测原声残留、粉噪与短音效损失', { timeout: 60000 }, overlap)
test(
  'MP-VAD Audio 双轨缺背景、角色重复、下载错轨均阻断，恢复后仅用原单背景',
  { timeout: 60000 },
  recoverTracks,
)
test('MP-VAD Audio 双轨受理超时后撤权拒绝、复权查回，迟到坏回执不触发重发', { timeout: 8000 }, recoverTimeout)
