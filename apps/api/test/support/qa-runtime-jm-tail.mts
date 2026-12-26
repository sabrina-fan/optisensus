import assert from 'node:assert/strict'
import type { JmTailFrameView } from '../../src/jm/tail-frame.ts'
import { sha256Hex } from './assets-http-flow.mts'
import {
  extractTailFrame,
  tailReadGrant,
  uploadFirstSegmentBytes,
  type PromptTestBase,
} from './jm-006-http-fixtures.mts'
import { createTwoSegmentTask } from './jm-006-http-scenarios.mts'
import type { Mp003Simulator, SimulatedExecution } from './mp-003-simulator.mts'
import { assertTailPixels, decodeTail, probeClip, type Rotation } from './qa-runtime-jm-media.mts'

async function readLocal(url: string): Promise<Buffer> {
  assert.equal(new URL(url).hostname, '127.0.0.1')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) })
  assert.equal(response.status, 200)
  return Buffer.from(await response.arrayBuffer())
}

function waitForFrame(media: Mp003Simulator, version: string): Promise<SimulatedExecution> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('未收到对应首段版本的取帧任务')), 5000)
    media.setFrameFixture(version, {
      hold: true,
      onHeld: (job) => {
        clearTimeout(timer)
        resolve(job)
      },
    })
  })
}

// 复用 MP-003 模拟器的排队与写授权，取帧输入只能来自业务实际提交的读授权。
async function finishFrame(media: Mp003Simulator, version: string, angle: Rotation, digest: string) {
  const job = await waitForFrame(media, version)
  const request = job.request
  assert.ok(request.operation === 'media.frame')
  assert.deepEqual(request.selection, { strategy: 'tail' })
  assert.deepEqual(request.output, { format: 'png', sizing: { mode: 'source' } })
  const source = request.transfer.readGrants[0]
  assert.equal(source.objectVersion, version)
  assert.equal(source.sha256, digest)
  const bytes = await readLocal(source.url)
  assert.equal(sha256Hex(bytes), digest)
  const { probe, actual } = probeClip(bytes, angle)
  const png = decodeTail(bytes)
  media.setFrameFixture(version, {
    bytes: png,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    actual,
    frameInterval: { firstPts: probe.firstPts, endPts: probe.firstPts + probe.durationPts, index: 15 },
  })
  await media.completeUploaded(job.executionId)
  return sha256Hex(png)
}

export async function checkRotatedTail(base: PromptTestBase, bytes: Buffer, angle: Rotation) {
  const task = await createTwoSegmentTask(base)
  const media = base.mediaSimulator
  const { probe } = probeClip(bytes, angle)
  const digest = sha256Hex(bytes)
  const offset = media.requests.length
  const upload = await uploadFirstSegmentBytes(base, task.id, {
    bytes,
    expectedVersion: task.version,
    fileName: `rotation-${angle}.mp4`,
    probeWidth: probe.width,
    probeHeight: probe.height,
    probe,
  })
  assert.equal(upload.status, 200, upload.text)
  const bound = upload.body as { task: { version: number }; tail_frame: JmTailFrameView }
  const source = bound.tail_frame.source
  assert.ok(source)
  assert.deepEqual([source.width, source.height, source.sha256], [720, 1280, digest])
  const probes = media.requests.slice(offset).filter((r) => r.path.endsWith('/media/probe'))
  assert.equal(probes.length, 1)
  const { assetVersionId } = probes[0]!.body as { assetVersionId: string }
  assert.ok(assetVersionId)
  const [imageDigest, result] = await Promise.all([
    finishFrame(media, assetVersionId, angle, digest),
    extractTailFrame(base, task.id, { expectedVersion: bound.task.version }),
  ])
  assert.equal(result.status, 200, result.text)
  const body = result.body as { tail_frame: JmTailFrameView; cache_hit: boolean }
  assert.equal(body.cache_hit, false)
  const cache = body.tail_frame.cache
  assert.ok(cache)
  assert.deepEqual([cache.width, cache.height, cache.content_type], [720, 1280, 'image/png'])
  assert.equal(cache.source_sha256, digest)
  assert.equal(cache.image_sha256, imageDigest)
  assert.equal((cache.actual_pts * cache.time_base_numerator) / cache.time_base_denominator, 3.75)
  const grant = await tailReadGrant(base, task.id)
  assert.equal(grant.status, 200, grant.text)
  const png = await readLocal((grant.body as { grant: { url: string } }).grant.url)
  assert.equal(sha256Hex(png), imageDigest)
  assertTailPixels(png, angle)
}
