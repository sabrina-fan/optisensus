import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SOUND_MUSIC_SPEC } from '../src/sound/constants.ts'
import { SoundError } from '../src/sound/errors.ts'
import { mixSound } from '../src/sound/mix.ts'
import { buildSoundSnapshot, validateSoundSnapshot } from '../src/sound/plan.ts'
import { parseSaveSoundBody } from '../src/sound/policy.ts'
import { compareDecodedAudio } from '../src/sound/verify.ts'
import {
  editorSnapshot,
  externalOf,
  externalTrack,
  planOf,
  sha,
  timelineOf,
  voiceTrack,
} from './support/sound-domain-fixtures.mts'

test('自动模式按镜头动作帧生成四处音效，固定配乐时长与画面逐帧一致', () => {
  const plan = planOf({ profile: 'natural' })
  assert.equal(plan.profile, 'natural')
  assert.deepEqual(plan.shots, [
    { index: 0, fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1, muted: false },
    { index: 1, fromFrame: 30, toFrame: 60, startSeconds: 1, endSeconds: 2, muted: false },
  ])
  assert.deepEqual(
    plan.actions.map((action) => [
      action.id,
      action.shotIndex,
      action.frame,
      action.kind,
      action.softEligible,
    ]),
    [
      ['act-0-1', 0, 6, 'tap', true],
      ['act-0-2', 0, 18, 'swipe', false],
      ['act-1-1', 1, 36, 'pop', true],
      ['act-1-2', 1, 48, 'chime', false],
    ],
  )
  assert.equal(plan.cues.length, 4)
  assert.deepEqual(
    plan.cues.map((cue) => [cue.actionId, cue.frame, cue.sampleStart]),
    [
      ['act-0-1', 6, 9600],
      ['act-0-2', 18, 28800],
      ['act-1-1', 36, 57600],
      ['act-1-2', 48, 76800],
    ],
  )
  assert.ok(plan.cues.every((cue) => cue.source.startsWith('builtin:synthetic-')))
  assert.ok(plan.cues.every((cue) => cue.license === 'CC0-1.0'))
  assert.ok(plan.actions.every((action) => action.active && !action.muted))
  assert.deepEqual(plan.music.spec, SOUND_MUSIC_SPEC)
  assert.equal(plan.music.frames, 60)
  assert.equal(plan.music.fps, 30)
  assert.equal(plan.music.sampleRate, 48000)
  assert.equal(plan.music.samples, 96000)
  assert.equal(plan.music.durationSeconds, 2)
  assert.equal(plan.catalog.length, 4)
  assert.ok(plan.catalog.every((entry) => entry.source.length > 0 && entry.license === 'CC0-1.0'))
  assert.equal(plan.planDigest.length, 64)
})

test('轻柔模式仅保留主动作且增益低于自动模式，关闭模式不编排音效但保留固定配乐', () => {
  const natural = planOf({ profile: 'natural' })
  const soft = planOf({ profile: 'soft' })
  const off = planOf({ profile: 'off' })
  assert.deepEqual(
    soft.cues.map((cue) => cue.actionId),
    ['act-0-1', 'act-1-1'],
  )
  assert.ok(soft.cues.every((cue) => cue.softEligible))
  for (const cue of soft.cues) {
    const naturalCue = natural.cues.find((entry) => entry.actionId === cue.actionId)
    assert.ok(naturalCue)
    assert.ok(Math.abs(naturalCue.gainDb - cue.gainDb - 5.5) < 1e-9)
  }
  assert.equal(soft.actions.filter((action) => action.active).length, 2)
  assert.equal(off.cues.length, 0)
  assert.ok(off.actions.every((action) => !action.active && !action.muted))
  assert.deepEqual(off.music, natural.music)
  assert.equal(off.music.samples, 96000)
})

test('单独关闭首镜只移除首镜音效，后续镜头动作与配乐保持不变', () => {
  const base = planOf({ profile: 'natural' })
  const muted = planOf({ profile: 'natural', mutedShots: [0] })
  assert.deepEqual(muted.mutedShots, [0])
  assert.equal(muted.shots[0]?.muted, true)
  assert.equal(muted.shots[1]?.muted, false)
  assert.deepEqual(
    muted.cues.map((cue) => cue.actionId),
    ['act-1-1', 'act-1-2'],
  )
  assert.deepEqual(
    muted.actions.map((action) => action.active),
    [false, false, true, true],
  )
  assert.deepEqual(muted.music, base.music)
  assert.equal(muted.planDigest === base.planDigest, false)
})

test('外部音效记录来源与授权并在授权不合规时拒绝入片', () => {
  const external = externalOf()
  const plan = planOf({ profile: 'natural', externalSounds: [external] })
  const action = plan.actions.find((entry) => entry.id === 'act-0-1')
  assert.ok(action)
  assert.equal(action.builtin, false)
  assert.equal(action.source, external.source)
  assert.equal(action.license, external.license)
  assert.equal(action.author, external.author)
  assert.equal(action.catalogId, 'ext-act-0-1')
  const cue = plan.cues.find((entry) => entry.actionId === 'act-0-1')
  assert.ok(cue)
  assert.equal(cue.builtin, false)
  assert.equal(cue.asset?.versionId, external.versionId)
  assert.ok(plan.catalog.some((entry) => entry.catalogId === 'ext-act-0-1' && entry.license === 'CC-BY-4.0'))
  for (const license of ['UNLICENSED', 'CC-BY-NC-4.0', '']) {
    assert.throws(
      () => planOf({ profile: 'natural', externalSounds: [externalOf({ license })] }),
      (error: unknown) => error instanceof SoundError && error.code === 'SOUND_LICENSE_REJECTED',
    )
  }
  assert.throws(
    () => planOf({ profile: 'natural', externalSounds: [externalOf({ actionId: 'act-9-9' })] }),
    (error: unknown) => error instanceof SoundError && error.code === 'SOUND_ASSET_INVALID',
  )
  assert.throws(
    () => planOf({ profile: 'natural', externalSounds: [external, external] }),
    (error: unknown) => error instanceof SoundError && error.code === 'SOUND_ASSET_INVALID',
  )
})

test('快照校验能发现动作帧、音效位置、授权和摘要被篡改', () => {
  const plan = planOf({ profile: 'natural', externalSounds: [externalOf()] })
  const checked = validateSoundSnapshot(plan)
  assert.equal(checked.plan.planDigest, plan.planDigest)
  const tamperedFrame = structuredClone(plan)
  tamperedFrame.cues[0]!.sampleStart += 1
  assert.throws(() => validateSoundSnapshot(tamperedFrame), /音效方案校验失败/)
  const tamperedAction = structuredClone(plan)
  tamperedAction.actions[0]!.frame += 1
  assert.throws(() => validateSoundSnapshot(tamperedAction), /音效方案校验失败/)
  const tamperedLicense = structuredClone(plan)
  tamperedLicense.externalSounds[0]!.license = 'UNLICENSED'
  assert.throws(
    () => validateSoundSnapshot(tamperedLicense),
    (error: unknown) => error instanceof SoundError && error.code === 'SOUND_LICENSE_REJECTED',
  )
  const tamperedDigest = structuredClone(plan)
  tamperedDigest.planDigest = sha('bad')
  assert.throws(() => validateSoundSnapshot(tamperedDigest), /音效方案校验失败/)
})

test('配乐样本数按帧数取整，24fps 与 30fps 均精确对齐时间线', () => {
  const timeline24 = { ...timelineOf(editorSnapshot()), fps: 24, frameCount: 48, durationSeconds: 2 }
  const plan24 = buildSoundSnapshot({
    editorRevision: 0,
    timeline: timeline24,
    profile: 'natural',
    mutedShots: [],
    externalSounds: [],
  }).snapshot
  assert.equal(plan24.music.samples, 96000)
  const timelineOdd = { ...timelineOf(editorSnapshot()), fps: 30, frameCount: 47, durationSeconds: 47 / 30 }
  const odd = buildSoundSnapshot({
    editorRevision: 0,
    timeline: timelineOdd,
    profile: 'natural',
    mutedShots: [],
    externalSounds: [],
  }).snapshot
  assert.equal(odd.music.samples, Math.round((47 / 30) * 48000))
})

test('关闭模式完整保留口播且只去除音效，自动与轻柔模式动作位置准确', () => {
  const voice = voiceTrack()
  const naturalPlan = planOf({ profile: 'natural' })
  const softPlan = planOf({ profile: 'soft' })
  const offPlan = planOf({ profile: 'off' })
  const natural = mixSound({ plan: naturalPlan, voice, externalTracks: new Map() })
  const soft = mixSound({ plan: softPlan, voice, externalTracks: new Map() })
  const off = mixSound({ plan: offPlan, voice, externalTracks: new Map() })
  assert.equal(off.analysis.voicePreserved, true)
  assert.equal(off.analysis.voice.samples, voice.length / 2)
  assert.equal(off.analysis.foley.rmsDb <= -100, true)
  assert.equal(off.analysis.music.present, true)
  assert.equal(off.analysis.music.samples, 96000)
  assert.equal(natural.analysis.cues.length, 4)
  assert.equal(soft.analysis.cues.length, 2)
  assert.ok(natural.analysis.foley.rmsDb > -80)
  assert.ok(natural.analysis.foley.rmsDb > soft.analysis.foley.rmsDb + 4)
  assert.ok(natural.analysis.voiceToBedDb > 6)
  assert.ok(soft.analysis.voiceToBedDb > 6)
  assert.ok(off.analysis.music.rmsDb > -60)
  assert.equal(natural.analysis.voice.rmsDb > natural.analysis.music.rmsDb + 6, true)
  const naturalCue = natural.analysis.cues.find((cue) => cue.actionId === 'act-0-1')
  const softCue = soft.analysis.cues.find((cue) => cue.actionId === 'act-0-1')
  assert.ok(naturalCue && softCue)
  assert.ok(Math.abs(naturalCue.appliedGainDb - softCue.appliedGainDb - 5.5) < 1e-6)
  assert.ok(natural.shots.every((shot) => shot.foley.rmsDb > -100))
  for (const cue of naturalPlan.cues) {
    const start = cue.sampleStart
    const windowEnd = Math.min(natural.mixed.length / 2, start + Math.round(0.06 * 48000))
    let peak = 0
    for (let i = start; i < windowEnd; i++) {
      for (let ch = 0; ch < 2; ch++) {
        const delta = natural.mixed[i * 2 + ch]! - off.mixed[i * 2 + ch]!
        peak = Math.max(peak, Math.abs(delta))
      }
    }
    assert.ok(peak > 0.01, `动作 ${cue.actionId} 应在帧 ${cue.frame} 附近产生音效`)
    let before = 0
    for (let i = Math.max(0, start - 200); i < start; i++) {
      for (let ch = 0; ch < 2; ch++) {
        before = Math.max(before, Math.abs(natural.mixed[i * 2 + ch]! - off.mixed[i * 2 + ch]!))
      }
    }
    assert.equal(before, 0, `动作 ${cue.actionId} 不应提前起音`)
  }
})

test('单独关闭首镜后首镜无音效差异，后续镜头仍按动作起音', () => {
  const voice = voiceTrack()
  const mutedPlan = planOf({ profile: 'natural', mutedShots: [0] })
  const naturalPlan = planOf({ profile: 'natural' })
  const muted = mixSound({ plan: mutedPlan, voice, externalTracks: new Map() })
  const natural = mixSound({ plan: naturalPlan, voice, externalTracks: new Map() })
  assert.equal(muted.analysis.cues.length, 2)
  assert.ok((muted.shots[0]?.foley.rmsDb ?? 0) <= -100)
  assert.ok((muted.shots[1]?.foley.rmsDb ?? -100) > -80)
  let shot0Delta = 0
  for (let i = 0; i < 48000 * 2; i++)
    shot0Delta = Math.max(shot0Delta, Math.abs(muted.mixed[i]! - natural.mixed[i]!))
  assert.ok(shot0Delta > 0.01)
  assert.equal(muted.analysis.music.samples, 96000)
  assert.equal(muted.analysis.voicePreserved, true)
})

test('外部音效按授权素材混入指定动作，缺失外部音轨时拒绝混音', () => {
  const voice = voiceTrack()
  const external = externalOf()
  const externalPlan = planOf({ profile: 'natural', externalSounds: [external] })
  const track = externalTrack()
  const mixed = mixSound({
    plan: externalPlan,
    voice,
    externalTracks: new Map([['act-0-1', track]]),
  })
  const cue = mixed.analysis.cues.find((entry) => entry.actionId === 'act-0-1')
  assert.ok(cue)
  assert.equal(cue.builtin, false)
  assert.equal(cue.source, external.source)
  assert.equal(cue.license, external.license)
  assert.equal(cue.renderedSamples, track.length / 2)
  assert.equal(cue.sampleStart, 9600)
  assert.throws(
    () => mixSound({ plan: externalPlan, voice, externalTracks: new Map() }),
    (error: unknown) => error instanceof SoundError && error.code === 'SOUND_RENDER_FAILED',
  )
})

test('口播长于时间线时完整保留且配乐时长仍与画面一致', () => {
  const voice = voiceTrack(2.4)
  const plan = planOf({ profile: 'off' })
  const mixed = mixSound({ plan, voice, externalTracks: new Map() })
  assert.equal(mixed.analysis.voicePreserved, true)
  assert.equal(mixed.analysis.voice.samples, voice.length / 2)
  assert.equal(mixed.analysis.music.samples, 96000)
  assert.equal(mixed.mixed.length / 2, voice.length / 2)
  assert.equal(mixed.analysis.voicePaddedSamples, 0)
})

test('口播长于画面时，尾部被抹掉或成片被截短都不能算两版混音一致', () => {
  const plan = planOf({ profile: 'off' })
  const full = voiceTrack(2.4)
  const silencedTail = Float32Array.from(full)
  const timelineSamples = plan.music.samples
  for (let index = timelineSamples * 2; index < silencedTail.length; index++) silencedTail[index] = 0
  const compared = {
    shots: plan.shots,
    fps: plan.music.fps,
    sampleRate: plan.music.sampleRate,
  }
  const tail = compareDecodedAudio({ ...compared, left: full, right: silencedTail })
  assert.equal(tail.identical, false)
  assert.ok(tail.totalDiffRms > 0)
  assert.equal(tail.samplesCompared, full.length / 2)
  assert.equal(tail.dominantShot, null)
  assert.equal(
    tail.shots.every((shot) => shot.diffRms === 0),
    true,
  )
  const truncated = compareDecodedAudio({
    ...compared,
    left: full,
    right: full.slice(0, timelineSamples * 2),
  })
  assert.equal(truncated.identical, false)
  assert.ok(truncated.totalDiffRms > 0)
  assert.equal(truncated.samplesCompared, full.length / 2)
  const kept = compareDecodedAudio({ ...compared, left: full, right: Float32Array.from(full) })
  assert.equal(kept.identical, true)
  const voice = voiceTrack(2)
  const padded = new Float32Array(full.length)
  padded.set(voice)
  const trailingSilence = compareDecodedAudio({ ...compared, left: padded, right: voice })
  assert.equal(trailingSilence.identical, true)
})

test('音频对比定位首镜差异并保持后续镜头相关性与旁白配乐检查', () => {
  const plan = planOf({ profile: 'natural' })
  const left = voiceTrack(2)
  const right = Float32Array.from(left)
  for (let i = 0; i < 48000; i++) {
    for (let ch = 0; ch < 2; ch++) right[i * 2 + ch]! += 0.15 * Math.sin(i * 0.05 + ch)
  }
  const comparison = compareDecodedAudio({
    left,
    right,
    shots: plan.shots,
    fps: plan.music.fps,
    sampleRate: plan.music.sampleRate,
  })
  assert.equal(comparison.samplesCompared, 96000)
  assert.equal(comparison.identical, false)
  assert.equal(comparison.dominantShot, 0)
  assert.equal(comparison.diffLocalized, true)
  assert.ok((comparison.shots[0]?.diffFraction ?? 0) > 0.98)
  assert.ok((comparison.shots[1]?.correlation ?? 0) > 0.9999)
  const same = compareDecodedAudio({
    left,
    right: Float32Array.from(left),
    shots: plan.shots,
    fps: plan.music.fps,
    sampleRate: plan.music.sampleRate,
  })
  assert.equal(same.identical, true)
  assert.equal(same.diffLocalized, true)
  assert.equal(
    same.shots.every((shot) => shot.correlation === 1),
    true,
  )
})

test('保存请求严格校验身份字段、模式与外部音效字段', () => {
  const valid = parseSaveSoundBody({
    expectedRevision: 0,
    editorRevision: 0,
    profile: 'soft',
    mutedShots: [0],
    externalSounds: [
      {
        actionId: 'act-0-1',
        assetId: 'asset-sfx',
        versionId: 'version-sfx',
        source: '合成外部音效库',
        license: 'CC0-1.0',
        author: '测试作者',
      },
    ],
  })
  assert.equal(valid.ok, true)
  const tampered = parseSaveSoundBody({
    expectedRevision: 0,
    editorRevision: 0,
    profile: 'natural',
    workspaceId: 'other',
  })
  assert.equal(tampered.ok, false)
  if (!tampered.ok) assert.equal(tampered.tampered, true)
  assert.equal(parseSaveSoundBody({ expectedRevision: 0, editorRevision: 0, profile: 'loud' }).ok, false)
  assert.equal(
    parseSaveSoundBody({ expectedRevision: 0, editorRevision: 0, profile: 'natural', mutedShots: [0, 0] }).ok,
    false,
  )
  assert.equal(
    parseSaveSoundBody({
      expectedRevision: 0,
      editorRevision: 0,
      profile: 'natural',
      externalSounds: [{ actionId: 'act-0-1', assetId: 'a', versionId: 'v', source: '', license: 'CC0-1.0' }],
    }).ok,
    false,
  )
})
