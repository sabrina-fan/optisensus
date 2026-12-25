import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertSoundError,
  comparisonOf,
  createSoundFixture,
  exportSoundRevision,
  requestSound,
  saveSoundRevision,
  soundContextOf,
  soundExportOf,
  soundStateOf,
  type SoundExportView,
  type SoundStateView,
  type SoundTarget,
} from './sound-http-flow.mts'
import {
  assertFrame,
  assertNaturalSnapshot,
  independentOutputCheck,
  verifyEndpoint,
} from './sound-http-mode-checks.mts'
import {
  correlationBetween,
  diffRmsBetween,
  downloadBytes,
  independentDecodeAudio,
  rmsDbBetween,
} from './sound-http-media.mts'

async function runNaturalMode(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
): Promise<SoundExportView> {
  const natural = soundExportOf(await exportSoundRevision(ctx, target, 1))
  assert.equal(natural.revision, 1)
  assert.equal(natural.result.profile, 'natural')
  assertFrame(natural)
  assert.equal(natural.result.mix.voicePreserved, true)
  assert.ok(natural.result.mix.voiceSamples >= 96000)
  assert.equal(natural.result.mix.music.samples, 96000)
  assert.equal(natural.result.mix.music.present, true)
  assert.equal(natural.result.mix.foley.present, true)
  assert.ok(natural.result.mix.voiceToBedDb >= 6)
  assert.deepEqual(
    natural.result.mix.cues.map((cue) => [
      cue.actionId,
      cue.frame,
      cue.sampleStart,
      cue.builtin,
      cue.license,
    ]),
    [
      ['act-0-1', 6, 9600, true, 'CC0-1.0'],
      ['act-0-2', 18, 28800, true, 'CC0-1.0'],
      ['act-1-1', 36, 57600, true, 'CC0-1.0'],
      ['act-1-2', 48, 76800, true, 'CC0-1.0'],
    ],
  )
  assert.ok(natural.result.mix.cues.every((cue) => cue.renderedSamples > 0 && cue.localDuckDb === 2))
  assert.ok(natural.result.mix.shots.every((shot) => shot.foley.rmsDb > -100 && shot.cueCount === 2))
  await verifyEndpoint(ctx, target, natural.id)
  const naturalAudio = await independentOutputCheck(natural)
  for (const shot of [0, 1]) {
    assert.ok(rmsDbBetween(naturalAudio, shot * 48000, (shot + 1) * 48000) > -25)
  }
  return natural
}

async function runSoftMode(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  savedNatural: SoundStateView,
  natural: SoundExportView,
): Promise<SoundExportView> {
  const savedSoft = soundStateOf(
    await saveSoundRevision(ctx, target, { expectedRevision: 1, editorRevision: 0, profile: 'soft' }),
    201,
  )
  assert.equal(savedSoft.currentRevision, 2)
  assert.equal(savedSoft.active?.summary.profile, 'soft')
  assert.deepEqual(
    savedSoft.active?.snapshot.cues.map((cue) => cue.actionId),
    ['act-0-1', 'act-1-1'],
  )
  assert.deepEqual(
    savedSoft.active?.snapshot.actions.map((action) => action.active),
    [true, false, true, false],
  )
  for (const cue of savedSoft.active?.snapshot.cues ?? []) {
    const naturalAction = savedNatural.active?.snapshot.actions.find((action) => action.id === cue.actionId)
    assert.ok(naturalAction)
    assert.ok(Math.abs(naturalAction.naturalGainDb - cue.gainDb - 5.5) < 1e-9)
  }
  const soft = soundExportOf(await exportSoundRevision(ctx, target, 2))
  assert.equal(soft.result.profile, 'soft')
  assertFrame(soft)
  assert.equal(soft.result.mix.cues.length, 2)
  assert.deepEqual(
    soft.result.mix.cues.map((cue) => cue.actionId),
    ['act-0-1', 'act-1-1'],
  )
  assert.equal(soft.result.mix.voicePreserved, true)
  assert.ok(soft.result.mix.voiceToBedDb >= 6)
  assert.ok(soft.result.mix.foley.present)
  assert.ok(soft.result.mix.foley.rmsDb < natural.result.mix.foley.rmsDb - 4)
  const naturalPrimary = natural.result.mix.cues.find((cue) => cue.actionId === 'act-0-1')
  const softPrimary = soft.result.mix.cues.find((cue) => cue.actionId === 'act-0-1')
  assert.ok(naturalPrimary && softPrimary)
  assert.ok(Math.abs(naturalPrimary.appliedGainDb - softPrimary.appliedGainDb - 5.5) < 1e-6)
  await independentOutputCheck(soft)
  return soft
}

async function runOffMode(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  natural: SoundExportView,
): Promise<SoundExportView> {
  const savedOff = soundStateOf(
    await saveSoundRevision(ctx, target, { expectedRevision: 2, editorRevision: 0, profile: 'off' }),
    201,
  )
  assert.equal(savedOff.currentRevision, 3)
  assert.equal(savedOff.active?.snapshot.cues.length, 0)
  assert.ok(savedOff.active?.snapshot.actions.every((action) => !action.active && !action.muted))
  const off = soundExportOf(await exportSoundRevision(ctx, target, 3))
  assert.equal(off.result.profile, 'off')
  assertFrame(off)
  assert.equal(off.result.mix.cues.length, 0)
  assert.equal(off.result.mix.foley.present, false)
  assert.ok(off.result.mix.foley.rmsDb <= -100)
  assert.equal(off.result.mix.music.present, true)
  assert.equal(off.result.mix.music.samples, 96000)
  assert.equal(off.result.mix.voicePreserved, true)
  assert.ok(off.result.mix.voiceSamples >= 96000)
  assert.ok(off.result.mix.voiceToBedDb >= 6)
  assert.ok(off.result.mix.music.rmsDb > -60)
  const offAudio = await independentOutputCheck(off)
  for (const shot of [0, 1]) {
    assert.ok(
      rmsDbBetween(offAudio, shot * 48000, (shot + 1) * 48000) > -25,
      `关闭模式镜头 ${shot + 1} 口播/配乐应保留`,
    )
  }
  const offVsNatural = comparisonOf(
    await requestSound(ctx, target.group, target.project.id, `/compare?left=${natural.id}&right=${off.id}`),
  )
  assert.equal(offVsNatural.ok, true)
  assert.equal(offVsNatural.videoFramesEqual, true)
  assert.equal(offVsNatural.timestampsEqual, true)
  assert.equal(offVsNatural.pixelsEqual, true)
  assert.equal(offVsNatural.identical, false)
  assert.equal(offVsNatural.diffLocalized, false)
  assert.deepEqual(offVsNatural.changedShots, [0, 1])
  assert.equal(offVsNatural.checks.voicePreserved, true)
  assert.equal(offVsNatural.checks.musicPresent, true)
  assert.equal(offVsNatural.checks.licensesApproved, true)
  assert.equal(offVsNatural.checks.audioDecoded, true)
  assert.ok(offVsNatural.shots.every((shot) => shot.correlation > 0.9))
  return off
}

async function runModeExports(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  initial: SoundStateView,
): Promise<{ natural: SoundExportView; soft: SoundExportView; off: SoundExportView }> {
  assert.equal(initial.initialized, false)
  assert.equal(initial.currentRevision, null)
  assert.equal(initial.editor.initialized, true)
  assert.equal(initial.editor.revision, 0)
  assert.deepEqual(initial.revisions, [])
  assert.equal(initial.active, null)
  assert.equal(initial.plan?.profile, 'natural')
  assert.equal(initial.plan?.cues.length, 4)
  const savedNatural = soundStateOf(
    await saveSoundRevision(ctx, target, { expectedRevision: 0, editorRevision: 0, profile: 'natural' }),
    201,
  )
  assert.equal(savedNatural.currentRevision, 1)
  assert.equal(savedNatural.revisions.length, 1)
  assertNaturalSnapshot(savedNatural)
  assert.deepEqual(savedNatural.exports, [])
  const revision1 = await requestSound(ctx, target.group, target.project.id, '/revisions/1')
  assert.equal(revision1.status, 200)
  const detail = (revision1.body as { soundRevision: { snapshot: unknown; exports: unknown[] } })
    .soundRevision
  assert.deepEqual(detail.snapshot, savedNatural.active?.snapshot)
  assert.deepEqual(detail.exports, [])
  const natural = await runNaturalMode(ctx, target)
  const soft = await runSoftMode(ctx, target, savedNatural, natural)
  const off = await runOffMode(ctx, target, natural)
  return { natural, soft, off }
}

async function assertReopenedMuted(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  savedMuted: SoundStateView,
): Promise<void> {
  const reopened = soundStateOf(await requestSound(ctx, target.group, target.project.id, ''))
  assert.equal(reopened.currentRevision, 5)
  assert.equal(reopened.active?.revision, 5)
  assert.deepEqual(reopened.active?.snapshot, savedMuted.active?.snapshot)
  assert.equal(reopened.exports.length, 4)
  const revision5 = await requestSound(ctx, target.group, target.project.id, '/revisions/5')
  assert.equal(revision5.status, 200)
  const detail5 = (revision5.body as { soundRevision: { snapshot: unknown } }).soundRevision
  assert.deepEqual(detail5.snapshot, savedMuted.active?.snapshot)
}

async function saveMutedRevision(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
): Promise<SoundStateView> {
  const savedMuted = soundStateOf(
    await saveSoundRevision(ctx, target, {
      expectedRevision: 4,
      editorRevision: 0,
      profile: 'natural',
      mutedShots: [0],
    }),
    201,
  )
  assert.equal(savedMuted.currentRevision, 5)
  assert.deepEqual(savedMuted.active?.summary.mutedShots, [0])
  assert.equal(savedMuted.active?.snapshot.shots[0]?.muted, true)
  assert.equal(savedMuted.active?.snapshot.shots[1]?.muted, false)
  assert.deepEqual(
    savedMuted.active?.snapshot.cues.map((cue) => cue.actionId),
    ['act-1-1', 'act-1-2'],
  )
  assert.deepEqual(
    savedMuted.active?.snapshot.actions.map((action) => [action.active, action.muted]),
    [
      [false, true],
      [false, true],
      [true, false],
      [true, false],
    ],
  )
  assert.equal(savedMuted.active?.snapshot.music.samples, 96000)
  return savedMuted
}

async function assertMutedExport(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
): Promise<{ muted: SoundExportView; mutedAgain: SoundExportView }> {
  const muted = soundExportOf(await exportSoundRevision(ctx, target, 5))
  assertFrame(muted)
  assert.equal(muted.result.mix.cues.length, 2)
  assert.deepEqual(
    muted.result.mix.cues.map((cue) => cue.actionId),
    ['act-1-1', 'act-1-2'],
  )
  assert.ok((muted.result.mix.shots[0]?.foley.rmsDb ?? 0) <= -100)
  assert.ok((muted.result.mix.shots[1]?.foley.rmsDb ?? -100) > -100)
  assert.ok(muted.result.mix.shots.every((shot) => shot.voice.rmsDb > -60 && shot.music.rmsDb > -60))
  const mutedAgain = soundExportOf(await exportSoundRevision(ctx, target, 5))
  assert.equal(mutedAgain.outputSha256, muted.outputSha256)
  assert.equal(mutedAgain.outputBytes, muted.outputBytes)
  await verifyEndpoint(ctx, target, muted.id)
  return { muted, mutedAgain }
}

async function assertMutedComparisons(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  naturalExport: SoundExportView,
  muted: SoundExportView,
  mutedAgain: SoundExportView,
): Promise<void> {
  const compare = comparisonOf(
    await requestSound(
      ctx,
      target.group,
      target.project.id,
      `/compare?left=${naturalExport.id}&right=${muted.id}`,
    ),
  )
  assert.equal(compare.ok, true)
  assert.equal(compare.leftRevision, 4)
  assert.equal(compare.rightRevision, 5)
  assert.equal(compare.videoFramesEqual, true)
  assert.equal(compare.timestampsEqual, true)
  assert.equal(compare.pixelsEqual, true)
  assert.equal(compare.identical, false)
  assert.equal(compare.dominantShot, 0)
  assert.equal(compare.diffLocalized, true)
  assert.ok((compare.shots[0]?.diffFraction ?? 0) > 0.9)
  assert.ok((compare.shots[1]?.correlation ?? 0) > 0.99)
  assert.ok((compare.shots[1]?.diffFraction ?? 1) < 0.05)
  assert.equal(compare.checks.voicePreserved, true)
  assert.equal(compare.checks.musicPresent, true)
  assert.equal(compare.checks.licensesApproved, true)
  const identical = comparisonOf(
    await requestSound(
      ctx,
      target.group,
      target.project.id,
      `/compare?left=${muted.id}&right=${mutedAgain.id}`,
    ),
  )
  assert.equal(identical.ok, true)
  assert.equal(identical.identical, true)
  assert.equal(identical.diffLocalized, true)
  assert.equal(identical.totalDiffRms, 0)
  assert.ok(identical.shots.every((shot) => shot.diffRms === 0 && shot.correlation === 1))
}

async function assertMutedAudio(naturalExport: SoundExportView, muted: SoundExportView): Promise<void> {
  const naturalAudio = independentDecodeAudio(await downloadBytes(naturalExport.playback.url))
  const mutedAudio = independentDecodeAudio(await downloadBytes(muted.playback.url))
  assert.ok(correlationBetween(naturalAudio, mutedAudio, 48000, 96000) > 0.99)
  assert.ok(diffRmsBetween(naturalAudio, mutedAudio, 0, 48000) > 0.003)
  for (const shot of [0, 1]) {
    assert.ok(rmsDbBetween(mutedAudio, shot * 48000, (shot + 1) * 48000) > -25)
  }
}

async function assertFinalExportLists(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  muted: SoundExportView,
  mutedAgain: SoundExportView,
): Promise<void> {
  const finalState = soundStateOf(await requestSound(ctx, target.group, target.project.id, ''))
  assert.equal(finalState.exports.length, 6)
  assert.equal(
    finalState.exports.every((entry) => entry.playback.url.length > 0),
    true,
  )
  const getExport = await requestSound(ctx, target.group, target.project.id, `/exports/${muted.id}`)
  assert.equal(getExport.status, 200)
  assert.equal((getExport.body as { soundExport: SoundExportView }).soundExport.id, muted.id)
  const revision5Listed = await requestSound(ctx, target.group, target.project.id, '/revisions/5')
  const listedExports = (revision5Listed.body as { soundRevision: { exports: SoundExportView[] } })
    .soundRevision.exports
  assert.equal(listedExports.length, 2)
  assert.deepEqual(
    listedExports.map((entry) => entry.id),
    [muted.id, mutedAgain.id],
  )
}

async function runMutedFirstShotAndReopen(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
): Promise<void> {
  const savedNatural = soundStateOf(
    await saveSoundRevision(ctx, target, { expectedRevision: 3, editorRevision: 0, profile: 'natural' }),
    201,
  )
  assert.equal(savedNatural.currentRevision, 4)
  const naturalExport = soundExportOf(await exportSoundRevision(ctx, target, 4))
  assertFrame(naturalExport)
  const savedMuted = await saveMutedRevision(ctx, target)
  await assertReopenedMuted(ctx, target, savedMuted)
  const { muted, mutedAgain } = await assertMutedExport(ctx, target)
  await assertMutedComparisons(ctx, target, naturalExport, muted, mutedAgain)
  await assertMutedAudio(naturalExport, muted)
  await assertFinalExportLists(ctx, target, muted, mutedAgain)
}

export async function runSoundModesScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const ctx = soundContextOf(env)
  const fixture = await createSoundFixture(ctx, 'soundmodes')
  const initial = soundStateOf(await requestSound(ctx, fixture.target.group, fixture.target.project.id, ''))
  await runModeExports(ctx, fixture.target, initial)
  await runMutedFirstShotAndReopen(ctx, fixture.target)
  const invalid = await requestSound(ctx, fixture.target.group, fixture.target.project.id, '/revisions/abc')
  assertSoundError(invalid, 400, 'SOUND_INVALID_INPUT')
  const missing = await requestSound(ctx, fixture.target.group, fixture.target.project.id, '/revisions/99')
  assertSoundError(missing, 404, 'SOUND_REVISION_NOT_FOUND')
}
