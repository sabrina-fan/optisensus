import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { sha256Hex } from './support/assets-http-flow.mts'
import { promptTestBase } from './support/jm-006-http-fixtures.mts'
import { apiContext, requestsOf, tourBase } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  RATE_480,
  readBudget,
  segmentBaseOf,
  submitOperations,
  TOUR_SEGMENTS,
} from './support/jm-010-generation-fixtures.mts'
import { previewOf, previewRemake, remakeGeneration } from './support/jm-011-recovery-fixtures.mts'
import {
  confirmSegment,
  issueSegmentGrant,
  readSegmentState,
  resetReviewScenarios,
  reviewSegment,
  setReviewScenarios,
  uploadSegment,
  type SegmentBase,
} from './support/jm-013-segment-review-fixtures.mts'
import { syntheticClip } from './support/jm-014-composition-media.mts'
import { fetchGrant } from './support/jm-http-flow.mts'
import { rotatedClip } from './support/qa-runtime-jm-media.mts'
import { checkRotatedTail } from './support/qa-runtime-jm-tail.mts'

let env: ApiHttpTestEnvironment
let clips: Record<90 | 270, Buffer>

before(async () => {
  clips = { 90: rotatedClip(90), 270: rotatedClip(270) }
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'QA-RUNTIME 即梦旋转尾帧与指定段重做',
    partSizeBytes: 64 * 1024,
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

for (const angle of [90, 270] as const) {
  test(`JM-006 旋转 ${angle}° 的首段按显示方向提取 720×1280 PNG，命中唯一白心末帧`, async () => {
    const base = await promptTestBase(apiContext(env), env.modelsSimulator!, env.simulator!, `rot-${angle}`)
    try {
      await checkRotatedTail(base, clips[angle], angle)
    } finally {
      base.mediaSimulator.setProbeOverride()
    }
  })
}

async function readAsset(base: SegmentBase, index: number, original: Buffer, versionId?: string) {
  const grant = await issueSegmentGrant(base, index, { purpose: 'transfer', versionId })
  const response = await fetchGrant(grant)
  assert.equal(response.status, 200)
  assert.equal(sha256Hex(response.bytes), sha256Hex(original), `第 ${index + 1} 段下载内容变化`)
  assert.ok(grant.versionId)
  return grant.versionId
}

async function prepareTour() {
  const base = await tourBase(env, 'remake-middle', {
    outfits: [
      { outfit_mode: 'base' },
      { outfit_mode: 'custom', outfit_custom: '深蓝色工装' },
      { outfit_mode: 'base' },
    ],
  })
  const segments = segmentBaseOf(base)
  const originals = [clips[90], syntheticClip({ color: 'green', seconds: 4 }), clips[270]]
  const assets: string[] = []
  for (const [i, clip] of originals.entries()) {
    await uploadSegment(segments, i, clip, { fileName: `segment-${i + 1}.mp4` })
    assets.push(await readAsset(segments, i, clip))
  }
  assert.equal(new Set(assets).size, 3)
  setReviewScenarios(base.models, TOUR_SEGMENTS[0]!.text, { durationMs: 4000 })
  const review = await reviewSegment(segments, 0)
  assert.equal(review.status, 200, review.text)
  const { versionId } = (review.body as { review: { versionId: string } }).review
  assert.ok(versionId)
  await confirmSegment(segments, 0, versionId)
  const beforeState = await readSegmentState(segments)
  assert.equal(beforeState.segments[0]!.state, 'confirmed')
  return { base, segments, originals, assets, beforeState }
}

test('JM-012 只重做带看第二段，前后段原资产与第二段历史资产仍可下载', async (t) => {
  t.after(() => resetReviewScenarios(env.modelsSimulator!))
  const { base, segments, originals, assets, beforeState } = await prepareTour()
  const old = beforeState.segments[1]!.activeVersionId
  assert.ok(old)
  const submits = submitOperations(base)
  const holds = base.platform.holdEvents.length
  const reads = base.platform.readGrants.length
  const preview = previewOf(await previewRemake(base, 2))
  assert.equal(base.platform.holdEvents.length, holds)
  assert.equal(base.platform.readGrants.length, reads)
  assert.deepEqual(preview.blockers, [])
  assert.equal(preview.eligible, true)
  assert.equal(preview.currentVersion?.versionId, old)
  assert.equal(preview.cost.additionalEstimatedAmount, RATE_480 * TOUR_SEGMENTS[1]!.duration)
  assert.deepEqual(
    preview.otherSegments.map((s) => [s.segmentIndex, s.activeVersionId, s.sha256, s.unchanged]),
    [0, 2].map((i) => [i + 1, beforeState.segments[i]!.activeVersionId, sha256Hex(originals[i]!), true]),
  )
  assert.equal(submitOperations(base), submits)
  const attempt = attemptOfAttempt(
    await remakeGeneration(base, {
      segmentIndex: 2,
      expectedVersion: preview.taskVersion,
      previewSignature: preview.previewSignature,
      idempotencyKey: 'qa-runtime-jm-middle',
    }),
  )
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.mode, 'replace')
  assert.equal(attempt.segmentIndex, 2)
  assert.equal(submitOperations(base), submits + 1)
  assert.ok(attempt.versionId && attempt.artifact)
  assert.notEqual(attempt.versionId, old)
  const afterState = await readSegmentState(segments)
  const middle = afterState.segments[1]!
  assert.equal(middle.activeVersionId, attempt.versionId)
  assert.equal(middle.versions.length, 2)
  assert.equal(middle.versions.find((v) => v.versionId === old)?.isActive, false)
  assert.equal(middle.versions.find((v) => v.isActive)?.sha256, attempt.artifact.digest)
  assert.notEqual(attempt.artifact.digest, sha256Hex(originals[1]!))
  assert.equal(await readAsset(segments, 1, originals[1]!, old), assets[1])
  const budget = await readBudget(base)
  assert.deepEqual(
    requestsOf(budget, 2).map((r) => r.status),
    ['settled'],
  )
  for (const i of [0, 2]) {
    assert.deepEqual(afterState.segments[i], beforeState.segments[i])
    assert.equal(await readAsset(segments, i, originals[i]!), assets[i])
    assert.deepEqual(requestsOf(budget, i + 1), [])
  }
})
