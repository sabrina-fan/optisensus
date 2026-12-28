import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import { applyLibrary, jmSend, jmTaskPath, taskOf, createTask } from './support/jm-http-flow.mts'
import { seedJmPricingRules } from './support/jm-009-http-fixtures.mts'
import { seedSpeechProfiles } from './support/jm-004-http-support.mts'
import { seedBaseProfiles, setBudget, type NarrationBase } from './support/jm-http-narration-fixtures.mts'
import { NARRATION_SEGMENTS } from './support/jm-010-generation-fixtures.mts'
import { REVIEW_BODY, setReviewScenarios } from './support/jm-013-segment-review-fixtures.mts'
import { previewOf } from './support/jm-011-recovery-fixtures.mts'
import { sha256Hex, putPart, splitParts } from './support/assets-http-flow.mts'
import { rotatedClip } from './support/qa-runtime-jm-media.mts'

type Post = (suffix: string, body: unknown) => ReturnType<typeof jmSend>
export async function upload(post: Post, prefix: string, bytes: Buffer) {
  const created = await post(prefix + '/uploads', {
    fileName: 'clip.mp4',
    contentType: 'video/mp4',
    byteSize: bytes.length,
  })
  assert.equal(created.status, 201)
  const { upload } = created.body as {
    upload: { uploadId: string; partSizeBytes: number; uploadGrant: { url: string } }
  }
  for (const [i, part] of splitParts(bytes, upload.partSizeBytes).entries()) {
    const sent = await putPart(upload.uploadGrant.url, i + 1, part, 'video/mp4')
    assert.equal(sent.status, 200)
  }
  return upload.uploadId
}

export async function narration(base: NarrationBase & { entitlementId: string }) {
  const { ctx, group, project, simulator } = base
  seedBaseProfiles(simulator, group.namespace)
  seedSpeechProfiles(simulator, group.namespace)
  const budgetGroup = { ...group, entitlementId: base.entitlementId }
  await setBudget(ctx, budgetGroup, 'synthetic-video-v1', 'provider_fee_micros', 5000000)
  await seedJmPricingRules(base, { rate720: 100, rate480: 50 })
  const segments = NARRATION_SEGMENTS.slice(0, 2)
  const task = taskOf(
    await createTask(ctx, group, project.id, {
      name: '合成口播',
      kind: 'narration',
      script: segments.map((s) => s.text).join('\n'),
      segments,
      scene: '客厅',
      speed: 4,
      budget: 5000,
      modelProfileKey: 'video-primary',
      modelParameters: { prompt: '合成口播', durationSec: 5 },
    }),
  )
  const voice = execFileSync(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-f', 'mp3', 'pipe:1'],
    { timeout: 10000 },
  )
  const library = await createReadyLibrary(ctx, group, { person: rotatedClip(90), voice })
  return taskOf(await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id }), 200)
}

export async function verifyRemake(base: NarrationBase, taskId: string, post: Post, first: Buffer) {
  const { ctx, group, project, simulator } = base
  // 同一首段再次上传，内容摘要相同，但不能复用另一平台版本的尾帧。
  const second = rotatedClip(90)
  for (const [i, bytes] of [first, second].entries()) {
    const prefix = '/segments/' + i
    const id = await upload(post, prefix, bytes)
    const uploaded = await post(prefix + '/uploads/' + id + '/complete', { sha256: sha256Hex(bytes) })
    assert.equal(uploaded.status, 201, uploaded.text)
  }
  setReviewScenarios(simulator, NARRATION_SEGMENTS[0]!.text, { durationMs: 4000 })
  const review = await post('/segments/0/review', REVIEW_BODY)
  assert.equal(review.status, 200, review.text)
  const { versionId } = (review.body as { review: { versionId: string } }).review
  const confirmed = await post('/segments/0/confirm', { confirmed: true, versionId })
  assert.equal(confirmed.status, 200, confirmed.text)
  const path = jmTaskPath(group, project.id) + '/' + taskId + '/generation/remake-preview?segmentIndex=2'
  const preview = previewOf(await jmSend(ctx, group, 'GET', path))
  assert.equal(preview.eligible, false)
  assert.deepEqual(
    preview.blockers.map((b) => b.code),
    ['JM_GENERATION_REFERENCE_INVALID'],
  )
  assert.equal(preview.currentVersion?.sha256, sha256Hex(second))
  assert.deepEqual(
    preview.otherSegments.map((s) => [s.activeVersionId, s.sha256]),
    [[versionId, sha256Hex(first)]],
  )
  const retry = await post('/tail-frame', { expectedVersion: preview.taskVersion })
  assert.equal(taskOf(retry, 200).version, preview.taskVersion)
  assert.equal((retry.body as { cache_hit: boolean }).cache_hit, true)
  const next = previewOf(await jmSend(ctx, group, 'GET', path))
  assert.deepEqual(next.blockers, preview.blockers)
  assert.equal(next.eligible, false)
  const refused = await post('/generation/remake', {
    segmentIndex: 2,
    expectedVersion: next.taskVersion,
    previewSignature: next.previewSignature,
    idempotencyKey: 'qa-frame-pair-remake',
  })
  assert.equal(refused.status, 409, refused.text)
  assert.match(refused.text, /JM_GENERATION_REFERENCE_INVALID/)
}
