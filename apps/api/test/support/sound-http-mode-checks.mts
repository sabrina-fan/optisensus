import assert from 'node:assert/strict'
import {
  requestSound,
  soundContextOf,
  type SoundExportView,
  type SoundStateView,
  type SoundTarget,
} from './sound-http-flow.mts'
import { downloadBytes, independentDecodeAudio, independentProbe } from './sound-http-media.mts'
import { sha256Hex } from './assets-http-flow.mts'

export function assertFrame(exported: SoundExportView): void {
  assert.equal(exported.result.verification.ok, true)
  assert.deepEqual(exported.result.verification.failures, [])
  assert.equal(exported.result.output.video.codec, 'h264')
  assert.equal(exported.result.output.video.fps, 30)
  assert.equal(exported.result.output.video.frameCount, 60)
  assert.equal(exported.result.output.audio.codec, 'aac')
  assert.equal(exported.result.output.audio.sampleRate, 48000)
  assert.equal(exported.result.output.audio.channels, 2)
  assert.equal(exported.result.frames.count, 60)
  assert.ok(Math.abs(exported.result.output.durationSeconds - 2) <= 0.3)
  assert.match(exported.outputSha256, /^[a-f0-9]{64}$/u)
  assert.ok(exported.playback.url.startsWith('http://127.0.0.1'))
}

export async function verifyEndpoint(
  ctx: ReturnType<typeof soundContextOf>,
  target: SoundTarget,
  exportId: string,
): Promise<void> {
  const response = await requestSound(ctx, target.group, target.project.id, `/exports/${exportId}/verify`, {
    method: 'POST',
  })
  assert.equal(response.status, 200, `复核响应异常: ${response.text}`)
  const body = response.body as {
    verification?: { ok: boolean; failures: string[]; checks: Record<string, boolean> }
  }
  assert.equal(body.verification?.ok, true, `复核未通过: ${JSON.stringify(body.verification)}`)
  assert.deepEqual(body.verification?.failures, [])
  assert.equal(body.verification?.checks.storedOutputMatches, true)
  assert.equal(body.verification?.checks.storedFramesMatches, true)
}

export async function independentOutputCheck(exported: SoundExportView): Promise<Float32Array> {
  const bytes = await downloadBytes(exported.playback.url)
  assert.equal(bytes.length, exported.outputBytes)
  assert.equal(sha256Hex(bytes), exported.outputSha256)
  const probe = independentProbe(bytes)
  const video = probe.streams.find((stream) => stream.codec_type === 'video')
  const audio = probe.streams.find((stream) => stream.codec_type === 'audio')
  assert.equal(video?.codec_name, 'h264')
  assert.equal(video?.nb_read_frames, '60')
  assert.equal(audio?.codec_name, 'aac')
  assert.equal(audio?.sample_rate, '48000')
  assert.equal(audio?.channels, 2)
  assert.ok(Math.abs(Number(probe.format.duration) - 2) <= 0.3)
  const pcm = independentDecodeAudio(bytes)
  assert.ok(pcm.length / 2 >= 96000)
  return pcm
}

export function assertNaturalSnapshot(state: SoundStateView): void {
  const active = state.active
  assert.ok(active)
  assert.equal(active.summary.profile, 'natural')
  assert.equal(active.summary.description, '音效方案 · 自动模式 · 保留完整口播')
  assert.equal(active.summary.editorRevision, 0)
  const snapshot = active.snapshot
  assert.deepEqual(snapshot.shots, [
    { index: 0, fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1, muted: false },
    { index: 1, fromFrame: 30, toFrame: 60, startSeconds: 1, endSeconds: 2, muted: false },
  ])
  assert.deepEqual(
    snapshot.actions.map((action) => [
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
  assert.deepEqual(
    snapshot.cues.map((cue) => [cue.actionId, cue.frame, cue.sampleStart, cue.builtin, cue.license]),
    [
      ['act-0-1', 6, 9600, true, 'CC0-1.0'],
      ['act-0-2', 18, 28800, true, 'CC0-1.0'],
      ['act-1-1', 36, 57600, true, 'CC0-1.0'],
      ['act-1-2', 48, 76800, true, 'CC0-1.0'],
    ],
  )
  assert.equal(snapshot.catalog.length, 4)
  assert.ok(
    snapshot.catalog.every(
      (entry) => entry.source.startsWith('builtin:synthetic-') && entry.license === 'CC0-1.0',
    ),
  )
  assert.equal(snapshot.music.spec.id, 'studio-calm')
  assert.equal(snapshot.music.spec.version, 1)
  assert.equal(snapshot.music.spec.bpm, 96)
  assert.equal(snapshot.music.spec.key, 'C')
  assert.equal(snapshot.music.spec.sampleRate, 48000)
  assert.equal(snapshot.music.frames, 60)
  assert.equal(snapshot.music.fps, 30)
  assert.equal(snapshot.music.samples, 96000)
  assert.equal(snapshot.music.durationSeconds, 2)
  assert.match(snapshot.planDigest, /^[a-f0-9]{64}$/u)
}
