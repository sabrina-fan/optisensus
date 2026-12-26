import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  approveStage,
  createEditFixture,
  editRequest,
  editOf,
  type EditArtifactView,
  type EditApprovalTarget,
} from './support/edit-approval-http-flow.mts'
import { createAnimationTemplate, uploadAnimationImage } from './support/animation-http-flow.mts'
import { createSnapshotFrom } from './support/animation-http-scenarios.mts'
import {
  createAnalysis,
  createReferenceProposal,
  activateProposal,
} from './support/reference-http-asserts.mts'
import {
  referenceContext,
  createReferenceScenario,
  seedStyleProfile,
} from './support/reference-http-flow.mts'
import { uploadNewAsset, assetsPath, createGroupProject, referenceOf } from './support/assets-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'

const dir = new URL('../../../.cache/qa74/', import.meta.url)
function ff(args: string[], input?: Buffer) {
  return execFileSync(ffmpegPathForTests(), ['-v', 'error', '-nostdin', ...args], {
    input,
    timeout: 20000,
    maxBuffer: 16 * 1024 * 1024,
  })
}
async function source(seconds: number) {
  const file = new URL('source-' + seconds + '.mp4', dir)
  ff([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=red:size=160x90:rate=4:duration=' +
      seconds +
      ',drawbox=color=green:t=fill:enable=between(t\\,2\\,5),drawbox=color=blue:t=fill:enable=gt(t\\,5)',
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=0.35*sin(2*PI*if(lt(t\\,5)\\,440\\,880)*t):s=48000:d=' + seconds,
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    fileURLToPath(file),
  ])
  return readFile(file)
}

test('CY-006 原片工程', async (t) => {
  await mkdir(dir, { recursive: true })
  const env = await startApiHttpTestEnvironment({
    batch: 'cyorig',
    label: '原片审批',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    await t.test('原片锁定 12 秒及代表段', () => twelve(env))
    await t.test('参考片不同声画，18 秒原片从第 3 秒取 10 秒', () => longReference(env))
    await t.test('拒绝错版、丢失音轨、畸形区间及越权参数', () => invalid(env))
    await t.test('修改叠层时不得丢失原片，暂停不得跨过确认', () => revision(env))
    await t.test('导入引用换版、撤权后审批和回读都拒绝', () => revoked(env))
  } finally {
    await env.stop()
  }
})
type Env = Awaited<ReturnType<typeof startApiHttpTestEnvironment>>
function uploadClip(
  ctx: ReturnType<typeof referenceContext>,
  target: EditApprovalTarget,
  bytes: Buffer,
  assetId?: string,
) {
  return uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'clip.mp4',
    name: '合成素材',
    purpose: 'source',
    category: 'video',
    contentType: 'video/mp4',
    bytes,
    ...(assetId ? { assetId } : {}),
  })
}

async function twelve(env: Env) {
  const ctx = referenceContext(env)
  const { target, snapshot, proposalId } = await createEditFixture(ctx, 'originalqa')
  const video = await uploadClip(ctx, target, await source(12))
  const original = {
    version: 1,
    assetId: video.asset.id,
    versionId: video.version.versionId,
    range: { startSeconds: 2, endSeconds: 10 },
  }
  const body = { animationSnapshotId: snapshot.snapshotId, proposalId, original }
  const edit = editOf(await editRequest(ctx, target, '', { method: 'POST', body }), 201)
  assert.deepEqual(edit.sampleRange, { startFrame: 8, endFrame: 40, startSeconds: 2, endSeconds: 10 })
  assert.deepEqual(edit.timeline, { width: 160, height: 90, fps: 4, frames: 48, durationSeconds: 12 })
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, { stage: 'screenshots', slot: 'B', version: edit.version }),
  )
  assert.ok(sample.sample)
  const clip = await decode(sample.sample, 'sample12', 8)
  const payload = { stage: 'sample', version: sample.version }
  const submit = (input: Record<string, unknown>) => approveStage(ctx, target, edit.editId, input)
  const count = env.platform.holdEvents.length
  assert.equal((await submit({ ...payload, version: edit.version })).status, 409)
  assert.equal((await submit({ ...payload, original })).status, 400)
  env.platform.corruptNextRead('empty')
  assert.equal((await submit(payload)).status, 502)
  const still = editOf(await editRequest(ctx, target, '/' + edit.editId))
  assert.deepEqual(
    [still.version, still.final, env.platform.holdEvents.length],
    [sample.version, null, count],
  )
  const final = editOf(await submit(payload))
  assert.ok(final.final)
  const movie = await decode(final.final, 'final12', 12)
  compare(clip, movie, 2)
  verifyTone(movie, 12)
  assert.equal((await submit(payload)).status, 409)
}

async function decode(artifact: EditArtifactView, name: string, duration: number) {
  assert.ok(artifact.playback)
  const url = new URL(artifact.playback.url)
  assert.equal(url.hostname, '127.0.0.1')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.ok(response.ok)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.outputSha256)
  const file = new URL(name + '.mp4', dir)
  await writeFile(file, bytes)
  const input = ['-i', fileURLToPath(file)]
  const video = ff([...input, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'])
  const audio = ff([...input, '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'])
  console.log(name, { duration: artifact.durationSeconds, frames: video.length / 43200, pcm: audio.length })
  assert.equal(video.length, 43200 * 4 * duration)
  assert.ok(Math.abs(audio.length - 16000 * duration) < 500)
  return { video, audio }
}

type Decoded = Awaited<ReturnType<typeof decode>>
function compare(clip: Decoded, movie: Decoded, start: number) {
  const offset = start * 4 * 43200
  assert.ok(clip.video.equals(movie.video.subarray(offset, offset + clip.video.length)))
  for (let i = 0; i < movie.video.length / 43200; i++) {
    const pixel = i * 43200 + (45 * 160 + 40) * 3
    const channel = i < 8 ? 0 : i <= 20 ? 1 : 2
    assert.ok(movie.video.readUInt8(pixel + channel) > 100, 'source frame ' + i)
  }
  for (let i = 0; i < clip.audio.length - 4000; i += 4000) {
    const actual = clip.audio.subarray(i, i + 4000)
    const expected = movie.audio.subarray(start * 16000 + i, start * 16000 + i + 4000)
    let error = 0,
      signal = 0
    for (let j = 0; j < 4000; j += 2) {
      const v = expected.readInt16LE(j)
      signal += v * v
      error += (v - actual.readInt16LE(j)) ** 2
    }
    assert.ok(signal > 1e9 && error / signal < 0.02, 'audio mismatch ' + i)
  }
}

async function revoked(env: Env) {
  const ctx = referenceContext(env)
  const { target, snapshot, proposalId } = await createEditFixture(ctx, 'importqa')
  const group = target.group
  const owner = await createGroupProject(ctx, group, '合成原片库')
  const upload = (bytes: Buffer, assetId?: string) =>
    uploadClip(ctx, { group, project: owner }, bytes, assetId)
  const first = await upload(await source(6))
  const assetId = first.asset.id
  const cookie = group.account.cookie
  const path = assetsPath(group, target.project.id) + '/' + assetId + '/references'
  const create = (versionId: string) =>
    editRequest(ctx, target, '', {
      method: 'POST',
      body: {
        proposalId,
        animationSnapshotId: snapshot.snapshotId,
        original: { version: 1, assetId, versionId },
      },
    })
  assert.equal((await create(first.version.versionId)).status, 404)
  const ref = referenceOf(await ctx.client.request(path, { method: 'POST', cookie, body: {} }), 201)
  const next = await upload(await source(7), assetId)
  assert.equal((await create(next.version.versionId)).status, 404)
  const edit = editOf(await create(ref.versionId), 201)
  assert.equal(edit.timeline.durationSeconds, 6)
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, { stage: 'screenshots', version: 1, slot: 'A' }),
  )
  assert.ok(sample.sample)
  await decode(sample.sample, 'import6', 6)
  assert.equal((await ctx.client.request(path + '/' + ref.id, { method: 'DELETE', cookie })).status, 200)
  const before = env.platform.readGrants.length
  const final = await approveStage(ctx, target, edit.editId, { stage: 'sample', version: sample.version })
  const detail = await editRequest(ctx, target, '/' + edit.editId)
  assert.deepEqual([final.status, detail.status, env.platform.readGrants.length - before], [404, 404, 0])
  const revision = await editRequest(ctx, target, '/' + edit.editId + '/revisions')
  assert.deepEqual([revision.status, env.platform.readGrants.length - before], [404, 0])
}

async function revision(env: Env) {
  const ctx = referenceContext(env)
  const { target, snapshot, secondSnapshot, proposalId } = await createEditFixture(ctx, 'revqa')
  const video = await uploadClip(ctx, target, await source(5))
  const original = { version: 1, assetId: video.asset.id, versionId: video.version.versionId }
  const create = () =>
    editRequest(ctx, target, '', {
      method: 'POST',
      body: { animationSnapshotId: snapshot.snapshotId, proposalId, original },
    })
  const edit = editOf(await create(), 201)
  const next = editOf(
    await editRequest(ctx, target, '/' + edit.editId + '/revise', {
      method: 'POST',
      body: { version: 1, animationSnapshotId: secondSnapshot.snapshotId },
    }),
  )
  const other = editOf(await create(), 201)
  const pause = await editRequest(ctx, target, '/' + other.editId + '/pause', {
    method: 'POST',
    body: { version: 1, targetStage: 'final', slot: 'A' },
  })
  assert.deepEqual([next.timeline.durationSeconds, pause.status], [5, 422])
}

function verifyTone(movie: Decoded, seconds: number) {
  const frequencies = []
  for (let sec = 0; sec < seconds; sec++) {
    let crossings = 0
    for (let i = sec * 16000 + 2; i < (sec + 1) * 16000; i += 2) {
      if (movie.audio.readInt16LE(i - 2) <= 0 && movie.audio.readInt16LE(i) > 0) crossings++
    }
    frequencies.push(crossings)
    assert.ok(Math.abs(crossings - (sec < 5 ? 440 : 880)) <= 3)
  }
  console.log('成片各秒正向过零次数', frequencies)
}
async function referenceFixture(env: Env) {
  const ctx = referenceContext(env)
  const target = await createReferenceScenario(env, ctx, 'longaudio', 3)
  const file = new URL('reference.mp4', dir)
  ff([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=yellow:size=160x90:rate=25:duration=3',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=260:duration=3',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    fileURLToPath(file),
  ])
  const reference = await uploadClip(ctx, target, await readFile(file))
  const id = reference.version.versionId
  assert.ok(env.simulator)
  env.simulator.setProbe(id, {
    width: 160,
    height: 90,
    codedWidth: 160,
    codedHeight: 90,
    rotation: 0,
    firstPts: 0,
    durationPts: 75,
    timeBaseNumerator: 1,
    timeBaseDenominator: 25,
    frameRateNumerator: 25,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: true,
    videoCodec: 'h264',
    audioCodec: 'aac',
  })
  env.simulator.setFrameFixture(id, {
    bytes: ff(['-i', fileURLToPath(file), '-frames:v', '1', '-f', 'mjpeg', 'pipe:1']),
    width: 160,
    height: 90,
  })
  seedStyleProfile(env, target.group, 'style-default', 'vendor-l-style-proposal-v1')
  const analysis = await createAnalysis(ctx, target, { asset: reference, startSeconds: 0.5, endSeconds: 2 })
  const proposal = await createReferenceProposal(ctx, target, analysis.analysisId, {
    profileKey: 'style-default',
    idempotencyKey: 'orig-reference',
  })
  await activateProposal(ctx, target, proposal.proposalId)
  const image = await uploadAnimationImage(ctx, target)
  const template = await createAnimationTemplate(ctx, target.group, '合成叠层')
  const snapshot = await createSnapshotFrom(ctx, target, image, template)
  return { target, ctx, reference, proposalId: proposal.proposalId, animationSnapshotId: snapshot.snapshotId }
}

async function longReference(env: Env) {
  const { target, ctx, reference, proposalId, animationSnapshotId } = await referenceFixture(env)
  const video = await uploadClip(ctx, target, await source(18))
  const create = (original: unknown) =>
    editRequest(ctx, target, '', { method: 'POST', body: { animationSnapshotId, proposalId, original } })
  assert.equal(
    (await create({ version: 1, assetId: reference.asset.id, versionId: reference.version.versionId }))
      .status,
    422,
  )
  const original = {
    version: 1,
    assetId: video.asset.id,
    versionId: video.version.versionId,
    range: { startSeconds: 3, endSeconds: 13 },
  }
  const edit = editOf(await create(original), 201)
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, {
      stage: 'screenshots',
      frameIndices: [0, 1, 2],
      version: 1,
    }),
  )
  assert.ok(sample.sample)
  const clip = await decode(sample.sample, 'sample18', 10)
  const final = editOf(
    await approveStage(ctx, target, edit.editId, { stage: 'sample', version: sample.version }),
  )
  assert.ok(final.final)
  const detail = editOf(await editRequest(ctx, target, '/' + edit.editId))
  assert.equal(detail.final?.approvalId, detail.approvals.at(-1)?.id)
  assert.ok(detail.final)
  const movie = await decode(detail.final, 'final18', 18)
  compare(clip, movie, 3)
  verifyTone(movie, 18)
}

async function invalid(env: Env) {
  const ctx = referenceContext(env)
  const { target, snapshot, proposalId } = await createEditFixture(ctx, 'origbad')
  const upload = (bytes: Buffer) => uploadClip(ctx, target, bytes)
  const video = await upload(await source(14))
  const post = async (original: unknown) =>
    (
      await editRequest(ctx, target, '', {
        method: 'POST',
        body: { animationSnapshotId: snapshot.snapshotId, proposalId, original },
      })
    ).status
  const key = { version: 1, assetId: video.asset.id, versionId: video.version.versionId }
  assert.equal(await post({ ...key, version: 2 }), 400)
  assert.equal(await post({ ...key, sha256: video.sha256 }), 400)
  assert.equal(await post({ ...key, versionId: 'missing' }), 404)
  assert.equal(await post(key), 422)
  for (const [startSeconds, endSeconds] of [
    [0, 7],
    [0, 13],
    [6, 15],
    [-1, 8],
    [1.01, 10],
  ]) {
    assert.equal(await post({ ...key, range: { startSeconds, endSeconds } }), 422)
  }
  const file = new URL('mute.mp4', dir)
  ff(['-y', '-i', fileURLToPath(new URL('source-14.mp4', dir)), '-an', '-c:v', 'copy', fileURLToPath(file)])
  const mute = await upload(await readFile(file))
  assert.equal(
    await post({
      ...key,
      assetId: mute.asset.id,
      versionId: mute.version.versionId,
      range: { startSeconds: 1, endSeconds: 10 },
    }),
    422,
  )
}
