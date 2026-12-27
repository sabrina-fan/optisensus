import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { isRecord } from '../src/mp-005-contract-base.ts'
import type { RemakePlanSnapshot, RemakeShot, RemakeShotReplacement } from '../src/remake-plan/types.ts'
import { resolveTools } from '../src/render/engine-support.ts'
import { makeShot } from './remake-depth-shot.mts'
import { renderRecorded } from './remake-dub-fixtures.mts'
import { readZipEntries } from './support/popost-fixtures.mts'
import {
  generateReplacementPng,
  generateSyntheticMultiShotMp4,
} from './support/remake-plan-media-fixtures.mts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'

const image: RemakeShotReplacement = {
  assetId: 'asset_rep',
  versionId: 'av_rep_v1',
  objectVersion: 'av_rep_v1',
  sha256: 'b'.repeat(64),
  contentType: 'image/png',
  fileName: 'rep.png',
  kind: 'image',
}
const video: RemakeShotReplacement = {
  ...image,
  versionId: 'av_video',
  objectVersion: 'av_video',
  contentType: 'video/mp4',
  fileName: 'rep.mp4',
  kind: 'video',
}

function snapshotFor(changes: Partial<RemakeShot>[]): RemakePlanSnapshot {
  return {
    format: 'optisensus.remake-plan@1',
    name: '前景轨迹复核',
    referenceId: 'rr_1',
    sourceVersionId: 'av_ref_v1',
    sourceObjectVersion: 'av_ref_v1',
    sourceSha256: '1'.repeat(64),
    width: 320,
    height: 180,
    fps: 30,
    frames: 90,
    durationSeconds: 3,
    fontFamily: 'Noto Sans CJK SC',
    audio: { sound: 'original', volume: 100 },
    depth: { jobId: 'depth', trackedFrames: 87, cameraCompensated: true, applied: true },
    shots: changes.map((patch, index) =>
      makeShot(index, {
        transition: 'cut',
        transitionFrames: 0,
        camera: 'follow',
        replacement: image,
        mediaKeys: Array.from({ length: 30 }, (_, frame) => [frame, frame * 0.004, 0, 1, 0]),
        ...patch,
      }),
    ),
  }
}

function decodeShots(ffmpeg: string, movie: Buffer) {
  const bytesPerShot = 320 * 180 * 30
  const frames = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', 'pipe:0', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'],
    { input: movie, timeout: 8000, maxBuffer: bytesPerShot * 4 },
  )
  assert.equal(frames.length, bytesPerShot * 3)
  return [0, 1, 2].map((i) => frames.subarray(i * bytesPerShot, (i + 1) * bytesPerShot))
}

test('IC-015 导出复核只计成稿选用的前景轨迹，保留分析快照', { timeout: 60000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'depth-review-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { ffmpegPath } = resolveTools(undefined)
  const normalized = { path: join(dir, 'source.mp4') }
  const repPngPath = join(dir, 'replacement.png')
  const wav = join(dir, 'take.wav')
  generateSyntheticMultiShotMp4(ffmpegPath, normalized.path)
  generateReplacementPng(ffmpegPath, repPngPath)
  execFileSync(
    ffmpegPath,
    ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1:sample_rate=48000', wav],
    { timeout: 8000 },
  )

  async function check(changes: Partial<RemakeShot>[], used: number[]) {
    const snapshot = snapshotFor(changes)
    const { result } = await renderRecorded({ snapshot, normalized, repPngPath }, wav)
    const entries = readZipEntries(result.bytes)
    const review: unknown = JSON.parse(entries.get('project/remake-review.json')!.toString())
    assert.deepEqual(review, JSON.parse(JSON.stringify(result.review)))
    assert.deepEqual(result.review.depthUsedShots, used)
    const notes = result.review.notes.filter((note) => note.includes('深度辅助已用于'))
    assert.deepEqual(notes, used.length ? [`深度辅助已用于 ${used.length} / 3 镜。`] : [])
    const plan: unknown = JSON.parse(entries.get('project/remake-map.json')!.toString())
    assert.ok(isRecord(plan))
    assert.deepEqual(plan.depth, snapshot.depth)
    assert.deepEqual(plan.shots, snapshot.shots)
    return entries.get('movie.mp4')!
  }

  const mixed = [{ replacement: null }, {}, { replacement: video }]
  const tracked = await check(mixed, [2, 3])
  const plain = await check(
    mixed.map((shot) => ({ ...shot, mediaKeys: null })),
    [],
  )
  const trackedFrames = decodeShots(ffmpegPath, tracked)
  const plainFrames = decodeShots(ffmpegPath, plain)
  assert.deepEqual(trackedFrames[0], plainFrames[0])
  assert.notDeepEqual(trackedFrames[1], plainFrames[1])
  assert.notDeepEqual(trackedFrames[2], plainFrames[2])
  await check([{ camera: 'fixed' }, { amount: 0 }, { camera: 'push' }], [])
  await check([{ mediaKeys: null }, { mediaKeys: [] }, { mediaKeys: [[0, 0, 0, 1, 0]] }], [])
})
