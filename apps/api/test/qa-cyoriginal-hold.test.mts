import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  approveStage,
  createEditFixture,
  editRequest,
  editOf,
  editsOf,
} from './support/edit-approval-http-flow.mts'
import { referenceContext } from './support/reference-http-flow.mts'
import { uploadNewAsset, assetsPath } from './support/assets-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'

async function fixture(env: ApiHttpTestEnvironment, kind: string) {
  const dir = new URL('../../../.cache/qa74/', import.meta.url)
  await mkdir(dir, { recursive: true })
  const file = new URL('portrait.mp4', dir)
  execFileSync(
    ffmpegPathForTests(),
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=90x160:r=25:d=13',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=570:sample_rate=44100:duration=13',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      fileURLToPath(file),
    ],
    { timeout: 15000 },
  )
  const ctx = referenceContext(env)
  const { target, snapshot, proposalId } = await createEditFixture(ctx, kind)
  const video = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'portrait.mp4',
    name: '合成竖片',
    purpose: 'source',
    category: 'video',
    contentType: 'video/mp4',
    bytes: await readFile(file),
  })
  const original = {
    version: 1,
    assetId: video.asset.id,
    versionId: video.version.versionId,
    range: { startSeconds: 1.2, endSeconds: 11.2 },
  }
  const edit = editOf(
    await editRequest(ctx, target, '', {
      method: 'POST',
      body: { animationSnapshotId: snapshot.snapshotId, proposalId, original },
    }),
    201,
  )
  const sample = editOf(
    await approveStage(ctx, target, edit.editId, { stage: 'screenshots', version: edit.version, slot: 'C' }),
  )
  assert.equal(sample.sample?.frames, 250)
  return { ctx, target, video, sample }
}

async function late(env: ApiHttpTestEnvironment, kind: 'release' | 'revoke') {
  const { ctx, target, video, sample } = await fixture(env, kind)
  const gate = env.platform.pauseNextHold()
  const count = env.platform.holdEvents.length
  const submit = approveStage(ctx, target, sample.editId, { stage: 'sample', version: sample.version })
  try {
    await Promise.race([gate.started, submit.then((result) => assert.fail('提前返回 ' + result.status))])
    const ref =
      assetsPath(target.group, target.project.id) + '/' + video.asset.id + '/references/' + video.reference.id
    const removed =
      kind === 'release'
        ? await ctx.client.request(ref, { method: 'DELETE', cookie: target.group.account.cookie })
        : await editRequest(ctx, target, '/' + sample.editId + '/revoke', {
            method: 'POST',
            body: { version: sample.version, reason: '重新确认' },
          })
    assert.equal(removed.status, 200)
  } finally {
    gate.release()
  }
  const response = await submit
  const summary = editsOf(await editRequest(ctx, target, '')).find((e) => e.editId === sample.editId)
  const holds = env.platform.holdEvents
    .slice(count)
    .filter((e) => e.action === 'acquire' && e.holderId.startsWith('animation:cyo_'))
  assert.equal(holds.length, 1)
  const held = holds.some((event) => env.platform.isHeld(event.versionId, event.holderId))
  assert.deepEqual(
    [response.status, summary?.stage, summary?.finalRenderId, held],
    [kind === 'release' ? 404 : 409, kind === 'release' ? 'sample' : 'screenshots', null, false],
  )
}

test('原片成片等待持有时撤权或撤销，迟到结果不得发布或保留持有', { timeout: 180000 }, async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'origlate',
    label: '原片迟到',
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
    await t.test('解除项目引用', () => late(env, 'release'))
    await t.test('审批撤销', () => late(env, 'revoke'))
  } finally {
    await env.stop()
  }
})
