import assert from 'node:assert/strict'
import { before, after, test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertSubmitBlocked, submitCurrent, tourBase } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  extractTourWardrobe,
  generationOf,
  getGeneration,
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
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: '带看人物版本', media: true, models: true })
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

test('未绑定独立人物的带看任务沿用授权素材库，丢回执后刷新不再次提交', async (t) => {
  const base = await tourBase(env, 'jm-tour-person-library', { outfits: tourOutfits() })
  base.models.loseNextResponseAfterCommit()
  const attempt = attemptOfAttempt(await submitCurrent(base, 1, 'tour-person-lib'))
  checkGateway(t, base, attempt)
  assert.equal(attempt.references[0]!.digest, base.task.media.person!.sha256)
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
