import { assertLibraryPortrait } from './support/jm-010-generation-jm008-tour-common.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { jmSend, jmTaskPath } from './support/jm-http-flow.mts'
import { roundResponseOf } from './support/jm-015-round-support.mts'
import { previewOf, previewRemake, remakeGeneration } from './support/jm-011-recovery-fixtures.mts'
import { savePrompts } from './support/jm-006-http-fixtures.mts'
import { syntheticPng } from './support/jm-008-reference-http-flow.mts'
import { reconfirmJmReferences, uploadJmReference } from './support/jm-010-generation-jm008-helpers.mts'
import { original, identical } from './support/jm-007-original-factory.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { submitCurrent, tourBase } from './support/jm-010-generation-api-checks.mts'
import { optimizeTour } from './support/jm-007-tour-http-flow.mts'
import {
  invocationSubmitBodies,
  attemptOfAttempt,
  currentTask,
  seedGeneratedArtifact,
  reviewAndConfirmGenerated,
  extractTourWardrobe,
  TOUR_SEGMENTS,
  type GenerationBase,
  type GenerationAttemptView,
} from './support/jm-010-generation-fixtures.mts'

test('JM-007 原版带看正文从保存路线进入模拟网关', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '带看原版',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const base = await tourBase(env, 'original-tour', { outfits: [] })
  seedOriginalProfile(base, 4000)
  const blocked = await submitCurrent(base, 1, 'jm-original-short')
  assert.match(blocked.text, /JM_MODEL_PARAMETERS_INVALID/u)
  assert.equal(invocationSubmitBodies(base).length, 0)
  seedOriginalProfile(base)
  const tour = { ...base, simulator: base.models }
  let clothing: Awaited<ReturnType<typeof extractTourWardrobe>> | undefined
  for (const [i, segment] of TOUR_SEGMENTS.entries()) {
    const before = await currentTask(base)
    const expected = original(i, before.id, before.round_key)
    identical(String(before.segments[i]!.prompt), expected)
    const result = attemptOfAttempt(await submitCurrent(base, i + 1, 'jm-original-' + i))
    assert.equal(result.status, 'succeeded')
    assertRequest(base, result, i, expected, segment.duration)
    assert.deepEqual(
      result.references.map((r) => r.label),
      i ? ['person', 'voice', 'first_segment_wardrobe'] : ['person', 'voice'],
    )
    for (const [position, role] of (['person', 'voice'] as const).entries()) {
      const media = before.media[role]!
      const digest = role === 'person' ? assertLibraryPortrait(base, result) : media.sha256
      assert.equal(result.references[position]!.digest, digest)
      assert.equal(result.references[position]!.mediaType, media.contentType)
    }
    if (i) {
      assert.equal(result.continuity?.referenceIncluded, false)
      assert.equal(result.references[2]!.platformVersionId, clothing!.extraction.platform_version_id)
      assert.equal(result.references[2]!.digest, clothing!.extraction.image_sha256)
    }
    seedGeneratedArtifact(base, result)
    await reviewAndConfirmGenerated(base, i, segment.text)
    if (!i) clothing = await extractTourWardrobe(base, result.artifact!.platformVersionId)
    const frozen = await currentTask(base)
    const optimized = await optimizeTour(tour, before.id, frozen.version)
    if (i === 2) assert.match(optimized.text, /JM_TOUR_NO_PENDING/u)
    else assert.equal(optimized.status, 200, optimized.text.slice(0, 120))
    const reopened = await currentTask(base)
    assert.deepEqual(reopened.segments.slice(0, i + 1), frozen.segments.slice(0, i + 1))
    assert.equal(reopened.spent, frozen.spent)
    assert.equal(invocationSubmitBodies(base).length, i + 1)
  }
  await checkNewRound(base)
})

async function checkNewRound(base: GenerationBase) {
  const task = await currentTask(base)
  const prior = original(0, task.id, task.round_key)
  const key = Array.from({ length: 80 }, (_, i) => 'tour-round-' + i).find(
    (k) => original(0, task.id, k) !== prior,
  )
  assert.ok(key)
  const url = jmTaskPath(base.group, base.project.id) + '/' + task.id + '/restart'
  const body = {
    id: task.id,
    mode: 'reuse',
    confirmed: true,
    expectedVersion: task.version,
    request_key: key,
    wardrobe: '青色工装',
  }
  const restart = async () => roundResponseOf(await jmSend(base.ctx, base.group, 'POST', url, body))
  const fresh = await restart()
  assert.equal(fresh.task.round_key, key)
  assert.equal((await restart()).unchanged, true)
  const expected = original(0, task.id, key).replace('米白色西装外套，浅色内搭，简洁首饰', '青色工装')
  identical(String(fresh.task.segments[0]!.prompt), expected)
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'new-round-first'))
  identical(first.prompt, expected)
  assertRequest(base, first, 3, expected, 24)
  assert.deepEqual(
    first.references.map((r) => r.label),
    ['person', 'voice'],
  )
  await checkRemake(base, 1, expected, first)
}

function seedOriginalProfile(base: GenerationBase, maxLength = 14500) {
  base.models.seedProfile(base.group.namespace, {
    purpose: 'video.generate',
    profileKey: base.profileKey,
    modelId: base.modelId,
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    capabilities: ['video.generate', 'media.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength },
      durationSec: { type: 'integer', min: 5, max: 30, required: true },
      watermark: { type: 'boolean', default: false },
      draft: { type: 'boolean' },
      omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
    },
    generation: {
      kinds: ['video'],
      aspectRatios: ['9:16'],
      resolutions: ['480p'],
      maxCount: 1,
      referenceRoles: ['reference', 'audio_reference'],
      maxReferences: 8,
      workflows: [],
    },
  })
}
function assertRequest(
  base: GenerationBase,
  result: GenerationAttemptView,
  i: number,
  expected: string,
  duration: number,
) {
  const requests = invocationSubmitBodies(base)
  assert.equal(requests.length, i + 1)
  const body = requests[i]!
  identical(String((body.parameters as Record<string, unknown>).prompt), expected)
  identical(result.prompt, expected)
  assert.match(String(body.idempotencyKey), /^jmid_[a-f0-9-]+$/u)
  const traceId = (body.context as Record<string, unknown>).traceId
  assert.match(String(traceId), /^[a-f0-9-]{36}$/u)
  assert.deepEqual(body, {
    contractVersion: SIM005_VERSION,
    expectedModel: { modelId: base.modelId, configVersion: 1 },
    context: {
      actorId: base.group.account.userId,
      namespace: base.group.namespace,
      tenantId: 'tenant-synthetic',
      clientId: 'client-synthetic',
      environment: 'test',
      traceId,
    },
    purpose: 'video.generate',
    profileKey: 'video-generation-tour',
    idempotencyKey: body.idempotencyKey,
    parameters: {
      durationSec: duration,
      draft: true,
      omniReferenceTaskType: 'reference',
      watermark: false,
      prompt: expected,
    },
    input: {
      generation: {
        kind: 'video',
        aspectRatio: '9:16',
        resolution: '480p',
        count: 1,
        references: result.references.map((r, j) => ({
          role: j === 1 ? 'audio_reference' : 'reference',
          sample: { assetVersionId: r.platformVersionId, digest: r.digest, mediaType: r.mediaType },
        })),
      },
    },
  })
}

test('JM-007 首段产品与后续同服参考顺序，手改换装原文重做', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '带看附件',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const base = await tourBase(env, 'original-product', {
    outfits: [
      { outfit_mode: 'base' },
      { outfit_mode: 'base' },
      { outfit_mode: 'custom', outfit_custom: '蓝衣' },
    ],
  })
  seedOriginalProfile(base)
  const product = await attachProduct(base)
  const tour = { ...base, simulator: base.models, mediaSimulator: base.media }
  const task = await currentTask(base)
  const override = '只读这句。'
  const saved = await savePrompts(tour, task.id, {
    expectedVersion: task.version,
    edits: [{ index: 3, text: override }],
  })
  assert.equal(saved.status, 200, saved.text.slice(0, 100))
  assert.ok(typeof product.processed.platform_version_id === 'string')
  const clothing = await generateFirst(base, product.processed.platform_version_id)
  const next = await currentTask(base)
  assert.equal(next.segments[2]!.prompt, override)
  const expected = original(1, task.id, task.round_key).replace(
    '不复述参考音频。',
    '不复述参考音频。产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。',
  )
  const second = attemptOfAttempt(await submitCurrent(base, 2, 'product-second'))
  assertRequest(base, second, 1, expected, 22)
  assert.deepEqual(
    second.references.map((r) => r.label),
    ['person', 'voice', 'product', 'first_segment_wardrobe'],
  )
  assert.equal(second.references[2]!.platformVersionId, product.processed.platform_version_id)
  assert.equal(second.references[3]!.platformVersionId, clothing.extraction.platform_version_id)
  seedGeneratedArtifact(base, second)
  await reviewAndConfirmGenerated(base, 1, TOUR_SEGMENTS[1]!.text)
  await checkOverride(base, override)
})
function attachProduct(base: GenerationBase, red = 40) {
  return uploadJmReference(base, 'product', {
    fileName: '合成.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [red, 120, 200]),
    crop: { x: 100, y: 50, width: 200, height: 240 },
  })
}
async function generateFirst(base: GenerationBase, productId: string) {
  const task = base.task
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'product-first'))
  const expected = original(0, task.id, task.round_key).replace(
    '不复述参考音频。',
    '不复述参考音频。产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。',
  )
  assertRequest(base, first, 0, expected, 24)
  assert.equal(first.references[2]!.platformVersionId, productId)
  assert.deepEqual(
    first.references.map((r) => r.label),
    ['person', 'voice', 'product'],
  )
  seedGeneratedArtifact(base, first)
  await reviewAndConfirmGenerated(base, 0, TOUR_SEGMENTS[0]!.text)
  const blocked = await submitCurrent(base, 2, 'missing-extraction')
  assert.match(blocked.text, /JM_GENERATION_REFERENCE_INVALID/u)
  assert.equal(invocationSubmitBodies(base).length, 1)
  await extractTourWardrobe(base, first.artifact!.platformVersionId)
  const clothing = await extractTourWardrobe(base, first.artifact!.platformVersionId, {
    x: 60,
    y: 200,
    width: 360,
    height: 360,
  })
  const stale = await submitCurrent(base, 2, 'changed-extraction')
  assert.match(stale.text, /首段上衣参考已变更/u)
  assert.equal(invocationSubmitBodies(base).length, 1)
  await reconfirmJmReferences(base)
  return clothing
}
async function checkOverride(base: GenerationBase, override: string) {
  const third = attemptOfAttempt(await submitCurrent(base, 3, 'product-third'))
  assertRequest(base, third, 2, override, 20)
  assert.deepEqual(
    third.references.map((r) => r.label),
    ['person', 'voice', 'product'],
  )
  await checkRemake(base, 3, override, third)
}
async function checkRemake(
  base: GenerationBase,
  segmentIndex: number,
  expected: string,
  prior: GenerationAttemptView,
) {
  const count = invocationSubmitBodies(base).length
  const preview = previewOf(await previewRemake(base, segmentIndex))
  assert.ok(preview.eligible, JSON.stringify(preview.blockers))
  identical(preview.plan!.prompt, expected)
  assert.equal(invocationSubmitBodies(base).length, count)
  const body = {
    segmentIndex,
    expectedVersion: preview.taskVersion,
    previewSignature: preview.previewSignature,
    idempotencyKey: 'original-redo-' + segmentIndex,
  }
  const attempt = attemptOfAttempt(await remakeGeneration(base, body))
  assert.equal(attempt.mode, 'replace')
  assert.equal(attempt.status, 'succeeded')
  identical(attempt.prompt, expected)
  assert.deepEqual(attempt.references, prior.references)
  assertRequest(base, attempt, count, expected, TOUR_SEGMENTS[segmentIndex - 1]!.duration)
  assert.equal(attemptOfAttempt(await remakeGeneration(base, body)).attemptId, attempt.attemptId)
  assert.equal(invocationSubmitBodies(base).length, count + 1)
}

test('JM-010 14500 单元手改不追加换装，A/B/B 不引用前段视频', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '换装边界',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const base = await tourBase(env, 'original-limit', {
    outfits: [
      { outfit_mode: 'base' },
      { outfit_mode: 'custom', outfit_custom: '蓝衣' },
      { outfit_mode: 'custom', outfit_custom: '蓝衣' },
    ],
  })
  seedOriginalProfile(base)
  const tour = { ...base, simulator: base.models, mediaSimulator: base.media }
  const text = '🧵'.repeat(7250)
  const saved = await savePrompts(tour, base.task.id, {
    expectedVersion: base.task.version,
    edits: [{ index: 2, text }],
  })
  assert.equal(saved.status, 200, saved.text.slice(0, 100))
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'limit-first'))
  seedGeneratedArtifact(base, first)
  await reviewAndConfirmGenerated(base, 0, TOUR_SEGMENTS[0]!.text)
  const before = await currentTask(base)
  identical(String(before.segments[1]!.prompt), text)
  const second = attemptOfAttempt(await submitCurrent(base, 2, 'limit-second'))
  assertRequest(base, second, 1, text, 22)
  assert.deepEqual(
    second.references.map((r) => r.label),
    ['person', 'voice'],
  )
  seedGeneratedArtifact(base, second)
  await reviewAndConfirmGenerated(base, 1, TOUR_SEGMENTS[1]!.text)
  const third = attemptOfAttempt(await submitCurrent(base, 3, 'limit-third'))
  assert.deepEqual(
    third.references.map((r) => r.label),
    ['person', 'voice'],
  )
  const expected = original(2, before.id, before.round_key).replace(
    /本段唯一服装：.*?整组场景风格：/u,
    '本段唯一服装：蓝衣。同一人物身份、脸型、发型、年龄与音色不变。本段按已确认的服装拍摄，换装只在硬切离场期间发生。整组场景风格：',
  )
  assertRequest(base, third, 2, expected, 20)
  assert.equal(invocationSubmitBodies(base).length, 3)
  await checkRemake(base, 3, expected, third)
})

test('带看首段产品替换待确认，拒绝旧引用且无网关调用', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '产品替换',
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const base = await tourBase(env, 'tour-product-replaced', { outfits: [] })
  seedOriginalProfile(base)
  await attachProduct(base)
  await attachProduct(base, 190)
  const before = await currentTask(base)
  const blocked = await submitCurrent(base, 1, 'product-not-confirmed')
  assert.match(blocked.text, /JM_GENERATION_REFERENCE_INVALID/u)
  assert.equal(invocationSubmitBodies(base).length, 0)
  assert.deepEqual(await currentTask(base), before)
})
