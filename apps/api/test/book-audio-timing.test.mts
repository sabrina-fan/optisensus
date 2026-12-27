import { renderProjectVideo } from '../src/editor-delivery/render.ts'
import { syntheticNarratedVideo } from './support/sound-http-fixtures.mts'
import { independentProbe } from './support/sound-http-media.mts'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSoundSnapshot, validateSoundSnapshot } from '../src/sound/plan.ts'
import { editorSnapshot, timelineOf } from './support/sound-domain-fixtures.mts'

function make(bookShotEnds: number[], mutedShots: number[] = []) {
  const timeline = { ...timelineOf(editorSnapshot()), bookShotEnds }
  return buildSoundSnapshot({
    editorRevision: 0,
    timeline,
    profile: 'natural',
    externalSounds: [],
    mutedShots,
  }).snapshot
}

test('图书分镜按真实帧界静音，跨秒长镜不拆分，重开和摘要仍绑定原时间轴', () => {
  const plan = make([29, 60], [0])
  assert.deepEqual(
    plan.shots.map((s) => [s.fromFrame, s.toFrame, s.muted]),
    [
      [0, 29, true],
      [29, 60, false],
    ],
  )
  assert.deepEqual(
    plan.cues.map((c) => [c.frame, c.sampleStart]),
    [
      [35, 56000],
      [48, 76800],
    ],
  )
  assert.deepEqual(validateSoundSnapshot(structuredClone(plan)).plan, plan)
  assert.throws(() =>
    validateSoundSnapshot({ ...plan, timeline: { ...plan.timeline, bookShotEnds: [30, 60] } }),
  )
  assert.equal(make([60]).shots.length, 1)
  assert.throws(() => make([60], [1]))
  assert.deepEqual(
    make([12, 23, 60], [2]).shots.map((s) => s.muted),
    [false, false, true],
  )
  for (const bad of [[], [0, 60], [10, 10, 60], [61, 60], [3.5, 60], [59]]) assert.throws(() => make(bad))
})

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
test('图书已混音轨与画面按相同停顿区间裁剪，不复制未剪音频', { timeout: 100000 }, async () => {
  const snapshot = editorSnapshot()
  snapshot.source.width = 320
  snapshot.source.height = 180
  const cut = {
    id: 'ptc_1_500_1000',
    silenceStartMs: 300,
    silenceEndMs: 1200,
    cutStartMs: 500,
    cutEndMs: 1000,
    fromFrame: 15,
    toFrame: 30,
  }
  snapshot.pauseTrim = { enabled: true, analysisId: 'trim-book', appliedCutIds: [cut.id], cuts: [cut] }
  const bytes = await renderProjectVideo({ snapshot, assets: new Map(), mix: syntheticNarratedVideo() })
  const { streams } = independentProbe(bytes)
  assert.equal(streams.find((s) => s.codec_type === 'video')?.nb_read_frames, '45')
  const audio = streams.find((s) => s.codec_type === 'audio')
  assert.ok(audio)
  assert.ok(Math.abs(Number(audio.duration) - 1.5) < 1 / 30, audio.duration)
})
