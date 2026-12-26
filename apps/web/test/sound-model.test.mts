import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  SOUND_LICENSE_OPTIONS,
  createExternalDraft,
  draftFromPlan,
  effectiveActionsOf,
  formatByteSize,
  formatDb,
  formatSeconds,
  mutedShotsLabel,
  parseSoundComparisonPayload,
  parseSoundExportPayload,
  parseSoundState,
  previewCuesOf,
  removeExternalDraft,
  saveSoundPayload,
  shortDigest,
  soundActionStatusLabel,
  soundAudioOptions,
  soundProfileDescription,
  soundProfileLabel,
  toggleMutedShot,
  updateExternalDraft,
} from '../lib/sound-model.ts'
import { assets, plan, soundComparisonPayload, soundExportPayload } from './support/sound-model-fixtures.mts'

test('音效模式标签、授权选项与状态文案', () => {
  assert.equal(soundProfileLabel('natural'), '自动')
  assert.equal(soundProfileLabel('soft'), '轻柔')
  assert.equal(soundProfileLabel('off'), '关闭')
  assert.match(soundProfileDescription('soft'), /5\.5dB/u)
  assert.deepEqual(
    SOUND_LICENSE_OPTIONS.map((option) => option.value),
    ['CC0-1.0', 'CC-BY-4.0', 'UNLICENSED'],
  )
  const draft = draftFromPlan(plan)
  assert.equal(soundActionStatusLabel(plan.actions[0]!, draft), '本次生效')
  assert.equal(soundActionStatusLabel(plan.actions[1]!, { ...draft, profile: 'soft' }), '轻柔模式略过')
  assert.equal(soundActionStatusLabel(plan.actions[0]!, { ...draft, mutedShots: [0] }), '本镜已关闭')
  assert.equal(soundActionStatusLabel(plan.actions[0]!, { ...draft, profile: 'off' }), '关闭模式不生效')
})

test('草稿从方案恢复并保留外部音效登记与工程修订', () => {
  const draft = draftFromPlan(plan)
  assert.equal(draft.profile, 'natural')
  assert.deepEqual(draft.mutedShots, [])
  assert.equal(draft.externalSounds.length, 1)
  assert.equal(draft.externalSounds[0]?.assetId, 'ast_audio')
  assert.equal(draft.externalSounds[0]?.fileName, 'chime.wav')
  assert.equal(draft.externalSounds[0]?.license, 'CC-BY-4.0')
  assert.equal(draft.externalSounds[0]?.author, '测试作者')
  assert.deepEqual(draftFromPlan(null), { profile: 'natural', mutedShots: [], externalSounds: [] })
  assert.equal(plan.externalSounds[0]?.actionId, 'act-0-1')
})

test('单镜关闭切换、外部音效增改删与保存请求整理', () => {
  assert.deepEqual(toggleMutedShot([], 0), [0])
  assert.deepEqual(toggleMutedShot([0], 0), [])
  assert.deepEqual(toggleMutedShot([1], 0), [0, 1])
  assert.equal(mutedShotsLabel([]), '无')
  assert.equal(mutedShotsLabel([0, 2]), '镜头 1、镜头 3')
  const option = soundAudioOptions(assets)[0]
  assert.ok(option)
  const created = createExternalDraft('k1', 'act-0-1', option, {
    source: ' 合成外部音效库 ',
    license: 'UNLICENSED',
    author: '  ',
  })
  const updated = updateExternalDraft([created], 'k1', { license: 'CC-BY-4.0', author: ' 作者 ' })
  assert.equal(updated[0]?.license, 'CC-BY-4.0')
  const removed = removeExternalDraft(updated, 'k1')
  assert.deepEqual(removed, [])
  const payload = saveSoundPayload(3, 1, {
    profile: 'soft',
    mutedShots: [1, 0],
    externalSounds: [updated[0]!, created].map((entry) => ({
      ...entry,
      source: ` ${entry.source} `,
    })),
  })
  assert.equal(payload.expectedRevision, 3)
  assert.equal(payload.editorRevision, 1)
  assert.equal(payload.profile, 'soft')
  assert.deepEqual(payload.mutedShots, [0, 1])
  assert.equal(payload.externalSounds[0]?.source, '合成外部音效库')
  assert.equal(payload.externalSounds[0]?.author, '作者')
  assert.equal(payload.externalSounds[1]?.author, undefined)
  assert.equal(payload.externalSounds[1]?.license, 'UNLICENSED')
})

test('草稿撤掉外部音效后，动作与预览回到内置音效而不是继续显示已删除素材', () => {
  const draft = draftFromPlan(plan)
  const removed = { ...draft, externalSounds: [] }
  const action = effectiveActionsOf(plan, removed).find((entry) => entry.id === 'act-0-1')
  assert.ok(action)
  assert.equal(action.builtin, true)
  assert.equal(action.catalogId, 'builtin-tap@1')
  assert.equal(action.source, 'builtin:synthetic-tap@1')
  assert.equal(action.author, 'Optisensus 洁净室合成')
  assert.equal(action.license, 'CC0-1.0')
  assert.equal(action.asset, undefined)
  const cue = previewCuesOf(plan, removed).find((entry) => entry.actionId === 'act-0-1')
  assert.ok(cue)
  assert.equal(cue.builtin, true)
  assert.equal(cue.source, 'builtin:synthetic-tap@1')
  assert.equal(cue.license, 'CC0-1.0')
  assert.equal(cue.asset, undefined)
  assert.equal(cue.durationSeconds, 0.16)
  const kept = effectiveActionsOf(plan, draft).find((entry) => entry.id === 'act-0-1')
  assert.equal(kept?.builtin, false)
  assert.equal(kept?.source, '合成外部音效库')
  assert.equal(previewCuesOf(plan, draft)[0]?.durationSeconds, 0.2)
})

test('自动、轻柔、关闭模式的预览音效位置与增益', () => {
  const draft = draftFromPlan(plan)
  const natural = previewCuesOf(plan, draft)
  assert.deepEqual(
    natural.map((cue) => [cue.actionId, cue.frame, cue.sampleStart, cue.gainDb]),
    [
      ['act-0-1', 6, 9600, -9],
      ['act-0-2', 18, 28800, -12],
      ['act-1-1', 36, 57600, -9],
      ['act-1-2', 48, 76800, -12],
    ],
  )
  assert.equal(natural[0]?.durationSeconds, 0.2)
  const soft = previewCuesOf(plan, { ...draft, profile: 'soft' })
  assert.deepEqual(
    soft.map((cue) => [cue.actionId, cue.gainDb, cue.sampleStart]),
    [
      ['act-0-1', -14.5, 9600],
      ['act-1-1', -14.5, 57600],
    ],
  )
  assert.deepEqual(previewCuesOf(plan, { ...draft, profile: 'off' }), [])
  assert.deepEqual(
    previewCuesOf(plan, { ...draft, mutedShots: [0] }).map((cue) => cue.actionId),
    ['act-1-1', 'act-1-2'],
  )
  assert.deepEqual(previewCuesOf(plan, { ...draft, mutedShots: [0, 1] }), [])
})

test('外部音频素材筛选与格式化助手', () => {
  const options = soundAudioOptions(assets)
  assert.equal(options.length, 1)
  assert.equal(options[0]?.id, 'ast_audio')
  assert.equal(options[0]?.versionId, 'av_audio')
  assert.equal(formatDb(-9), '-9.0 dB')
  assert.equal(formatDb(null), '—')
  assert.equal(formatSeconds(2), '2s')
  assert.equal(formatByteSize(2048), '2.0 KB')
  assert.equal(formatByteSize(1024 * 1024 * 2), '2.00 MB')
  assert.equal(shortDigest('a'.repeat(64), 8), 'aaaaaaaa')
})

test('解析音效状态响应并拒绝异常响应', () => {
  const state = parseSoundState({
    status: 'ok',
    sound: {
      initialized: false,
      currentRevision: null,
      editor: { initialized: true, revision: 0, fps: 30, frameCount: 60, durationSeconds: 2 },
      revisions: [],
      active: null,
      plan,
      planEditorRevision: 0,
      exporter: 'server-ffmpeg',
      exports: [],
    },
  })
  assert.equal(state.plan?.music.samples, 96000)
  assert.throws(() => parseSoundState({ status: 'ok', sound: { initialized: false } }), /响应异常/u)
  assert.throws(() => parseSoundState({ status: 'error' }), /响应异常/u)
  assert.match(plan.planDigest, /^[c]{64}$/u)
})

test('解析音效导出响应并拒绝异常响应', () => {
  const exported = parseSoundExportPayload(soundExportPayload)
  assert.equal(exported.result.profile, 'natural')
  assert.equal(exported.result.mix.voiceSamples, 96000)
  assert.throws(() => parseSoundExportPayload({ status: 'ok', soundExport: { id: 'sne_1' } }), /响应异常/u)
  assert.throws(() => parseSoundExportPayload({ status: 'error' }), /响应异常/u)
})

test('解析混音对比响应并拒绝异常响应', () => {
  const comparison = parseSoundComparisonPayload(soundComparisonPayload)
  assert.equal(comparison.dominantShot, 0)
  assert.equal(comparison.ok, true)
  assert.throws(() => parseSoundComparisonPayload({ status: 'ok', comparison: { ok: true } }), /响应异常/u)
  assert.throws(() => parseSoundComparisonPayload({ status: 'error' }), /响应异常/u)
})
