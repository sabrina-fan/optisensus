import { encode, illustration } from './support/jm-008-synthetic-portrait.mts'
import assert from 'node:assert/strict'
import { before, after, test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertSubmitBlocked, submitCurrent, tourBase } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  extractTourWardrobe,
  generationOf,
  getGeneration,
  GENERATION_ASYNC_PROFILE,
  overridePrompt,
  stopGeneration,
  invocationSubmitBodies,
  readBudget,
  refreshGeneration,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  submitOperations,
  TOUR_SEGMENTS,
  type GenerationBase,
  type GenerationAttemptView,
} from './support/jm-010-generation-fixtures.mts'
import {
  assertProcessedReference,
  removeJmReference,
  uploadJmReference,
  sendJmReferenceUpload,
  reconfirmJmReferences,
} from './support/jm-010-generation-jm008-helpers.mts'
import { tourOutfits, uploadTourReferences } from './support/jm-010-generation-jm008-tour-common.mts'
import { PERSON_CROP } from './support/jm-008-reference-http-assert.mts'
import { syntheticVideo } from './support/jm-008-reference-http-flow.mts'
import { assertJmError, deleteLibrary, restoreLibrary } from './support/jm-http-flow.mts'

function checkGateway(t: TestContext, base: GenerationBase, attempt: GenerationAttemptView) {
  const input = invocationSubmitBodies(base).at(-1)!.input as {
    generation: { references: { sample: { assetVersionId: string; digest: string } }[] }
  }
  const sent = input.generation.references.map(({ sample }) => [sample.assetVersionId, sample.digest])
  assert.deepEqual(
    sent,
    attempt.references.map((r) => [r.platformVersionId, r.digest]),
  )
  t.diagnostic(
    sent
      .map(
        ([version, digest], i) =>
          attempt.references[i]!.label + ' ' + version!.slice(-10) + '/' + digest!.slice(0, 12),
      )
      .join(' '),
  )
}

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '带看人物版本',
    media: true,
    models: true,
  })
})
after(async () => env?.stop())

test('带看无预设首帧，三段网关均收到已裁切人物，换装只去掉上衣', async (t) => {
  const base = await tourBase(env, 'jm-tour-person', { outfits: tourOutfits() })
  const before = await readBudget(base)
  const refs = await uploadTourReferences(base)
  assert.notEqual(refs.person.processed.sha256, base.task.media.person!.sha256)
  base.models.setAuthorization(base.group.namespace, base.profileKey, 'revoked', null)
  await assertSubmitBlocked(base, 1, 'tour-person-revoked', 403, 'JM_AUTHORIZATION_REVOKED')
  base.models.setAuthorization(base.group.namespace, base.profileKey, 'active', null)
  const libraryId = base.task.libraryId!
  assert.equal((await deleteLibrary(base.ctx, base.group, libraryId, { confirmed: true })).status, 200)
  await assertSubmitBlocked(base, 1, 'tour-person-library-disabled', 409, 'JM_MATERIAL_UNAVAILABLE')
  assert.equal((await restoreLibrary(base.ctx, base.group, libraryId)).status, 200)
  assert.equal(submitOperations(base), 0)
  assert.deepEqual(await readBudget(base), before)
  let wardrobe: Awaited<ReturnType<typeof extractTourWardrobe>> | undefined
  for (const index of [1, 2, 3]) {
    const attempt = attemptOfAttempt(await submitCurrent(base, index, 'tour-person-' + index))
    checkGateway(t, base, attempt)
    const labels = ['person', 'voice', 'product', 'location']
    if (index === 2) labels.push('first_segment_wardrobe')
    assert.deepEqual(
      attempt.references.map((r) => r.label),
      labels,
    )
    assertProcessedReference(attempt.references[0]!, refs.person.processed, 1)
    assertProcessedReference(attempt.references[2]!, refs.product.processed, 1)
    assertProcessedReference(attempt.references[3]!, refs.location.processed, 1)
    assert.equal(attempt.references[1]!.digest, base.task.media.voice!.sha256)
    if (index === 2) {
      assert.equal(attempt.references[4]!.platformVersionId, wardrobe!.extraction.platform_version_id)
      assert.equal(attempt.references[4]!.digest, wardrobe!.extraction.image_sha256)
    }
    if (index === 1) assertJmError(await removeJmReference(base, 'person'), base.group, 409, 'JM_TASK_LOCKED')
    if (index < 3) {
      seedGeneratedArtifact(base, attempt)
      await reviewAndConfirmGenerated(base, index - 1, TOUR_SEGMENTS[index - 1]!.text)
      if (index === 1) wardrobe = await extractTourWardrobe(base, attempt.artifact!.platformVersionId)
    }
  }
  const history = generationOf(await getGeneration(base))
  assert.equal(history.attempts.length, 3)
  for (const attempt of history.attempts)
    assertProcessedReference(attempt.references[0]!, refs.person.processed, 1)
  assert.equal(submitOperations(base), 3)
  assert.deepEqual(
    (await readBudget(base)).requests.map((r) => r.status),
    ['settled', 'settled', 'settled'],
  )
})

test('带看人物自动取景失败、替换未确认及移除均不新增用量，确认后才发送新版', async (t) => {
  const base = await tourBase(env, 'jm-tour-person-change', { outfits: tourOutfits() })
  const before = await readBudget(base)
  const source = {
    fileName: 'plain.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'olive' }),
  }
  assertJmError(await sendJmReferenceUpload(base, 'person', source), base.group, 422, 'JM_REFERENCE_INVALID')
  await uploadJmReference(base, 'person', { ...source, crop: PERSON_CROP })
  assert.equal((await removeJmReference(base, 'person')).status, 200)
  await assertSubmitBlocked(base, 1, 'tour-person-removed', 409, 'JM_GENERATION_REFERENCE_INVALID')
  await uploadJmReference(base, 'person', { ...source, crop: PERSON_CROP })
  const changed = await uploadJmReference(base, 'person', {
    ...source,
    crop: PERSON_CROP,
    trim: { start: 0, duration: 2 },
  })
  await assertSubmitBlocked(base, 1, 'tour-person-stale', 409, 'JM_GENERATION_REFERENCE_INVALID')
  await reconfirmJmReferences(base)
  assert.deepEqual(await readBudget(base), before)
  assert.equal(submitOperations(base), 0)
  const attempt = attemptOfAttempt(await submitCurrent(base, 1, 'tour-person-confirmed'))
  checkGateway(t, base, attempt)
  assertProcessedReference(attempt.references[0]!, changed.processed, Number(changed.reference.revision))
  assert.equal(submitOperations(base), 1)
})

test('直接库带看自动裁切人物，丢回执后刷新不再次提交', async (t) => {
  const base = await tourBase(env, 'jm-tour-person-library', { outfits: tourOutfits() })
  base.models.loseNextResponseAfterCommit()
  const attempt = attemptOfAttempt(await submitCurrent(base, 1, 'tour-person-lib'))
  checkGateway(t, base, attempt)
  const portrait = attempt.references[0]!
  assert.notEqual(portrait.digest, base.task.media.person!.sha256)
  assert.equal(base.platform.version(portrait.platformVersionId)?.sha256, portrait.digest)
  assert.equal(base.platform.version(portrait.sourceVersionId!)?.sha256, base.task.media.person!.sha256)
  assert.equal(portrait.cropVersion, 'head-motion-face-v1')
  assert.notEqual(portrait.platformVersionId, portrait.sourceVersionId)
  const reads = base.platform.readGrants.length
  const holds = base.platform.holdEvents.length
  const replay = attemptOfAttempt(await submitCurrent(base, 1, 'tour-person-lib'))
  assert.deepEqual(replay.references, attempt.references)
  assert.equal(base.platform.readGrants.length, reads)
  assert.equal(base.platform.holdEvents.length, holds)
  const refreshed = attemptOfAttempt(await refreshGeneration(base, { attemptId: attempt.attemptId }))
  assert.equal(refreshed.status, 'succeeded')
  assert.equal(refreshed.attemptId, attempt.attemptId)
  assert.deepEqual(refreshed.references, attempt.references)
  assert.deepEqual(
    (await readBudget(base)).requests.map((request) => request.status),
    ['settled'],
  )
  assert.equal(submitOperations(base), 1)
})

for (const faces of [[], [158, 482]]) {
  test('直接库带看人物无法识别时拒绝生成且零预留，合成人脸数 ' + faces.length, async () => {
    const base = await tourBase(env, 'tour-faces-' + faces.length, { person: encode(illustration(faces)) })
    const before = await readBudget(base)
    const holds = base.platform.holdEvents.length
    await assertSubmitBlocked(base, 1, 'tour-invalid-face', 422, 'JM_REFERENCE_INVALID')
    assert.equal(submitOperations(base), 0)
    assert.deepEqual(await readBudget(base), before)
    assert.equal(base.platform.holdEvents.length, holds)
    assert.deepEqual(generationOf(await getGeneration(base)).attempts, [])
  })
}

test('带看同键并发仅取景、预留和提交一次，在途持有直至取消', async () => {
  const base = await tourBase(env, 'tour-portrait-async', { profileKey: GENERATION_ASYNC_PROFILE })
  await overridePrompt(base, 1, '合成带看首段')
  const send = () => submitCurrent(base, 1, 'tour-portrait-async')
  const results = (await Promise.all([send(), send()])).map((response) => attemptOfAttempt(response))
  const pending = results.find((result) => result.status === 'pending')
  assert.ok(pending?.invocationId)
  assert.equal(results[0]!.attemptId, results[1]!.attemptId)
  const portrait = pending.references[0]!
  assert.ok(portrait.sourceVersionId)
  assert.equal(base.platform.readGrants.filter((g) => g.versionId === portrait.sourceVersionId).length, 1)
  const holder = 'jm-portrait:' + pending.attemptId
  assert.ok(base.platform.isHeld(portrait.platformVersionId, holder))
  assert.deepEqual(
    (await readBudget(base)).requests.map((r) => r.status),
    ['reserved'],
  )
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  base.models.setUsageOverride(invocation.usageId, { state: 'released' })
  assert.equal(attemptOfAttempt(await stopGeneration(base, {})).status, 'cancelled')
  assert.equal(base.platform.isHeld(portrait.platformVersionId, holder), false)
  assert.equal(submitOperations(base), 1)
  assert.equal((await readBudget(base)).reserved_total, 0)
})

test('取景期间撤销素材库授权，禁止预留、送单和遗留持有', async () => {
  const base = await tourBase(env, 'tour-portrait-revoke')
  const gate = base.platform.pauseNextRead()
  const before = await readBudget(base)
  const pending = submitCurrent(base, 1, 'tour-portrait-revoke')
  try {
    await Promise.race([gate.started, pending.then(() => assert.fail('未读取人物'))])
    assert.equal(
      (await deleteLibrary(base.ctx, base.group, base.task.libraryId!, { confirmed: true })).status,
      200,
    )
  } finally {
    gate.release()
  }
  assertJmError(await pending, base.group, 409, 'JM_MATERIAL_UNAVAILABLE')
  assert.equal(submitOperations(base), 0)
  assert.deepEqual((await readBudget(base)).requests, before.requests)
  for (const event of base.platform.holdEvents.filter((e) => e.holderId.startsWith('jm-portrait:'))) {
    assert.equal(base.platform.isHeld(event.versionId, event.holderId), false)
  }
})

test('自动人物持有失败不预留，同键重放不重做，显式新单复用已处理版本', async () => {
  const base = await tourBase(env, 'tour-portrait-hold')
  base.platform.failNext('hold')
  await assertSubmitBlocked(base, 1, 'portrait-no-hold', 503, 'PLATFORM_UNAVAILABLE')
  const failed = attemptOfAttempt(await submitCurrent(base, 1, 'portrait-no-hold'))
  assert.equal(failed.status, 'failed')
  assert.deepEqual((await readBudget(base)).requests, [])
  assert.equal(submitOperations(base), 0)
  const retry = attemptOfAttempt(await submitCurrent(base, 1, 'portrait-new-order'))
  assert.equal(retry.status, 'succeeded')
  assert.deepEqual(retry.references, failed.references)
  const portrait = retry.references[0]!
  assert.equal(base.platform.readGrants.filter((g) => g.versionId === portrait.sourceVersionId).length, 1)
  assert.deepEqual(base.platform.activeHolds(portrait.platformVersionId), [])
  assert.equal(submitOperations(base), 1)
})
