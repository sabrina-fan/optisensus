import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { creationSoundPlan } from '../src/book-creation-sound.ts'
import { mixSound } from '../src/sound/mix.ts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook, snapshotStudio, fetchBytes } from './support/book-studio-http-client.mts'
import { verifyPlayableFilm } from './support/book-studio-http-assert.mts'
import { studioPdf, syntheticSpeechWav } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  creationResponseBody,
  createDraftWithAudio,
  creationBookOf,
} from './support/book-studio-creation-http-support.mts'
import { creationDraftOf, type CreationDraft } from './support/book-studio-creation-evidence-assert.mts'
import { requestSound, soundStateOf, soundExportOf } from './support/sound-http-flow.mts'

function samples(input: Buffer, filter = 'anull') {
  const bytes = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-i',
      'pipe:0',
      '-map',
      '0:a:0',
      '-af',
      filter,
      '-ar',
      '48000',
      '-ac',
      '2',
      '-f',
      'f32le',
      'pipe:1',
    ],
    { input, maxBuffer: 8 * 1024 * 1024, timeout: 15000 },
  )
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
}
function rms(pcm: Float32Array, start: number, length: number) {
  const part = pcm.subarray(Math.round(start * 96000), Math.round((start + length) * 96000))
  return Math.sqrt(part.reduce((sum, n) => sum + n * n, 0) / part.length)
}

function interruptedVoice() {
  const voice = syntheticSpeechWav()
  // 保持 220 Hz 单频，留出两个动作点之间可独立测量配乐的静音段。
  for (let i = 44; i < voice.length; i += 2) voice.writeInt16LE(voice.readInt16LE(i) * 6, i)
  voice.fill(0, 44 + 32000, 44 + 7 * 32000)
  return voice
}

function verifyPlan(saved: CreationDraft, wav: Buffer) {
  const plan = creationSoundPlan(saved)
  const off = creationSoundPlan(saved, 'off')
  const muted = creationSoundPlan(saved, 'natural', [0])
  assert.ok(plan && off && muted)
  assert.deepEqual(plan.timeline.bookShotEnds, [180, 252])
  assert.deepEqual(
    plan.cues.map((c) => c.frame),
    [36, 108, 194, 223],
  )
  assert.deepEqual(
    muted.cues.map((c) => c.frame),
    [194, 223],
  )
  assert.deepEqual(off.cues, [])
  assert.deepEqual(off.music, plan.music)
  assert.notEqual(plan.planDigest, off.planDigest)
  assert.notEqual(plan.planDigest, muted.planDigest)
  const voice = samples(wav)
  const original = voice.slice()
  const mix = mixSound({ plan, voice, externalTracks: new Map() })
  assert.deepEqual(voice, original)
  assert.equal(mix.mixed.length, 403200 * 2)
  assert.ok(rms(mix.mixed, 2, 0.5) > 0.01)
  assert.ok(rms(mix.mixed, 3.6, 0.2) > rms(mix.mixed, 2.6, 0.2) * 1.5)
  assert.ok(mix.analysis.voiceToBedDb >= 6)
  const { audio } = saved
  assert.ok(audio)
  assert.throws(() => creationSoundPlan({ ...saved, audio: { ...audio, versionId: 'av_other' } }))
  assert.throws(() => creationSoundPlan({ ...saved, revision: saved.revision + 1 }))
  assert.throws(() => creationSoundPlan({ ...saved, scenes: [saved.scenes[0]!] }))
}

test('自动创作按已锁配音和真实分镜规划，批量交接重启后关闭动作无残响', { timeout: 150000 }, async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'initialbatch', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const voice = interruptedVoice()
  const draft = await createDraftWithAudio(ctx, group, book.id, voice)
  const res = await batchCreation(ctx, group, book.id, {
    batchId: 'initial-batch',
    items: [{ draftId: draft.id, mode: 'pick', styleIds: ['STY-02'] }],
  })
  const project = batchOf(creationResponseBody(res)).items[0]?.enroll?.projectId
  assert.ok(project)
  const saved = creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  verifyPlan(saved, voice)
  const film = await verifyPlayableFilm(saved.exports[0]!, draft.revision, 1)
  const pcm = samples(film)
  assert.ok(rms(pcm, 0.2, 0.4) > 0.15)
  assert.ok(rms(pcm, 7.5, 0.4) > 0.15)
  const next = await h.restart()
  soundStateOf(
    await requestSound(next, group, project, '/revisions', {
      method: 'POST',
      body: { expectedRevision: 0, editorRevision: 0, profile: 'off', mutedShots: [], externalSounds: [] },
    }),
    201,
  )
  const mix = soundExportOf(
    await requestSound(next, group, project, '/revisions/1/exports', { method: 'POST', body: {} }),
  )
  const remix = (await fetchBytes(mix.playback.url)).bytes
  const off = samples(remix)
  const high = samples(remix, 'highpass=f=3500')
  assert.ok(rms(high, 3.6, 0.2) < 0.005, '关闭动作不应残留第一镜的滑动音')
  assert.ok(rms(off, 2, 0.5) > 0.01)
  assert.ok(rms(off, 7.5, 0.4) > 0.15)
})
