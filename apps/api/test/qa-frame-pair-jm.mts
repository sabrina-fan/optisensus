import { seededOpeningId } from './support/qa-load-pricing.mts'
import { identity } from './support/qa-cny-runtime.mts'
import { narration, verifyRemake, upload } from './qa-frame-pair-remake.mts'
import { verifyExecution, verifyDenied } from './qa-frame-pair-evidence.mts'
import assert from 'node:assert/strict'
import type { QaLoadEnvironment } from './support/qa-load-environment-types.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { jmSend, jmTaskPath, taskOf } from './support/jm-http-flow.mts'
import { sha256Hex } from './support/assets-http-flow.mts'
import { rotatedClip, probeClip, assertTailPixels } from './support/qa-runtime-jm-media.mts'
import type { JmTailFrameView } from '../src/jm/tail-frame.ts'

export async function jm(env: QaLoadEnvironment) {
  const group = await identity(env, 'jm')
  const { ctx } = env
  const project = await createNamedProject(ctx, group, '指定段尾帧')
  const entitlementId = seededOpeningId(env.context, group)
  const base = { ctx, group, project, simulator: env.simulator, entitlementId }
  const task = await narration(base)
  const post = (suffix: string, body: unknown) =>
    jmSend(ctx, group, 'POST', jmTaskPath(group, project.id) + '/' + task.id + suffix, body)
  const bytes = rotatedClip(270)
  const { actual } = probeClip(bytes, 270)
  const uploadId = await upload(post, '/first-segment', bytes)
  const digest = sha256Hex(bytes)
  const bound = await post('/first-segment/complete', {
    expectedVersion: task.version,
    uploadId,
    sha256: digest,
  })
  assert.equal(bound.status, 200, bound.text)
  const result = await post('/tail-frame', { expectedVersion: taskOf(bound, 200).version })
  assert.equal(result.status, 200, result.text)
  const { tail_frame, cache_hit } = result.body as { tail_frame: JmTailFrameView; cache_hit: boolean }
  assert.equal(cache_hit, false)
  const cache = tail_frame.cache
  assert.ok(cache)
  assert.equal(cache.source_sha256, digest)
  assert.deepEqual(
    [cache.actual_pts, cache.time_base_numerator, cache.time_base_denominator],
    [actual.pts, 1, 16384],
  )
  const version = taskOf(result, 200).version
  const replay = await post('/tail-frame', { expectedVersion: version })
  assert.equal(taskOf(replay, 200).version, version)
  assert.equal((replay.body as { cache_hit: boolean }).cache_hit, true)
  const invalid = await post('/tail-frame/read-grant', { purpose: 'publish' })
  assert.equal(invalid.status, 400)
  for (const purpose of ['preview', 'transfer']) {
    const response = await post('/tail-frame/read-grant', { purpose })
    assert.equal(response.status, 200)
    const grant = (response.body as { grant: { url: string; purpose: string; versionId: string } }).grant
    assert.equal(grant.purpose, purpose)
    if (purpose === 'preview') await verifyDenied(env, group, grant.versionId)
    assert.equal(new URL(grant.url).origin, env.gateway.url)
    const image = await fetch(grant.url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    assert.equal(image.status, 200)
    const png = Buffer.from(await image.arrayBuffer())
    assert.equal(sha256Hex(png), cache.image_sha256)
    assertTailPixels(png, 270)
  }
  const submits = env.provider.stats().modelSubmitCount
  await verifyRemake(base, task.id, post, bytes)
  assert.equal(env.provider.stats().modelSubmitCount, submits)
  await verifyExecution(env, group, digest, cache.image_sha256)
}
