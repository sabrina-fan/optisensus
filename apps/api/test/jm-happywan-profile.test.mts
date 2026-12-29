import { assertLibraryPortrait } from './support/jm-010-generation-jm008-tour-common.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { WardrobeExtractionView } from './support/jm-008-reference-http-assert.mts'
import { narrationBase, submitCurrent, tourBase } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  extractGeneratedTail,
  extractTourWardrobe,
  GENERATION_ASYNC_PROFILE,
  invocationSubmitBodies,
  lookupRequests,
  NARRATION_SEGMENTS,
  readBudget,
  refreshGeneration,
  reviewAndConfirmGenerated,
  seedGeneratedArtifact,
  stopGeneration,
  submitOperations,
  TOUR_SEGMENTS,
  type GenerationAttemptView,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'

type SubmitBody = {
  expectedModel: { modelId: string; configVersion: number }
  parameters: Record<string, unknown>
  input: {
    generation: {
      resolution: string
      aspectRatio: string
      references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
    }
  }
}

function seedHappyWanProfile(base: GenerationBase): void {
  base.models.seedCredential(base.group.namespace, {
    alias: 'vendor-happywan',
    provider: 'happywan',
    mode: 'encrypted',
    secret: 'synthetic-jm-happywan',
  })
  base.models.seedProfile(base.group.namespace, {
    purpose: 'video.generate',
    profileKey: base.profileKey,
    modelId: base.modelId,
    provider: 'happywan',
    credentialAlias: 'vendor-happywan',
    capabilities: ['video.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', required: true, maxLength: 14500 },
      durationSec: { type: 'integer', required: true, min: 2, max: 45 },
      generateAudio: { type: 'boolean' },
      watermark: { type: 'boolean' },
      omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
    },
    generation: {
      kinds: ['video'],
      aspectRatios: ['9:16'],
      resolutions: ['480p', '720p'],
      maxCount: 1,
      referenceRoles: ['reference', 'audio_reference'],
      maxReferences: 8,
      workflows: [],
    },
  })
}

async function assertSettledOnce(base: GenerationBase, usageId?: string) {
  const settled = await readBudget(base)
  assert.equal(settled.actual_spent_total, 80)
  assert.equal(settled.reserved_total, 0)
  if (usageId !== undefined) assert.equal(settled.requests[0]?.usage_id, usageId)
  const changes = settled.ledger_entries.filter(
    (entry) => entry.kind === 'settle' || entry.kind === 'release',
  )
  assert.deepEqual(
    changes.map((entry) => entry.kind),
    ['settle'],
  )
  assert.equal(settled.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 1)
}

function assertSubmission(
  base: GenerationBase,
  attempt: GenerationAttemptView,
  expected: {
    text: string
    durationSec: number
    resolution: string
    tailDigest?: string
    wardrobe?: Pick<WardrobeExtractionView, 'platform_version_id' | 'image_sha256'>
  },
): void {
  const body = invocationSubmitBodies(base).at(-1) as unknown as SubmitBody
  assert.equal(attempt.status, 'succeeded')
  assert.ok(attempt.invocationId)
  assert.equal(base.models.invocation(base.group.namespace, attempt.invocationId)?.provider, 'happywan')
  assert.equal(attempt.durationSec, expected.durationSec)
  assert.ok(attempt.prompt.includes(expected.text))
  assert.deepEqual(body.expectedModel, { modelId: base.modelId, configVersion: base.task.modelConfigVersion })
  assert.deepEqual(body.parameters, {
    prompt: attempt.prompt,
    durationSec: expected.durationSec,
    generateAudio: true,
    watermark: true,
    omniReferenceTaskType: 'reference',
  })
  assert.equal(body.input.generation.resolution, expected.resolution)
  assert.equal(body.input.generation.aspectRatio, '9:16')
  const { person, voice } = base.task.media
  assert.ok(person && voice)
  const digest = base.task.kind === 'tour' ? assertLibraryPortrait(base, attempt) : person.sha256
  const references = [{ role: 'reference', digest, mediaType: person.contentType }]
  if (expected.tailDigest !== undefined) {
    references.push({ role: 'reference', digest: expected.tailDigest, mediaType: 'image/png' })
  }
  references.push({ role: 'audio_reference', digest: voice.sha256, mediaType: voice.contentType })
  if (expected.wardrobe) {
    references.push({ role: 'reference', digest: expected.wardrobe.image_sha256, mediaType: 'image/png' })
    assert.equal(
      body.input.generation.references[2]?.sample.assetVersionId,
      expected.wardrobe.platform_version_id,
    )
  }
  assert.deepEqual(
    body.input.generation.references.map(({ sample }) => sample.assetVersionId),
    attempt.references.map(({ platformVersionId }) => platformVersionId),
  )
  assert.deepEqual(
    body.input.generation.references.map(({ role, sample }) => ({
      role,
      digest: sample.digest,
      mediaType: sample.mediaType,
    })),
    references,
  )
}

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '即梦视频档案参数',
    media: true,
    models: true,
  })
})

after(async () => env?.stop())

test('HappyWan 档案未声明 draft 时，口播首段 720p，第二段 480p 携带首段尾帧', async () => {
  const narration = await narrationBase(env, 'jm-profile-narration', {
    modelParameters: { generateAudio: true, watermark: true },
  })
  seedHappyWanProfile(narration)
  const first = attemptOfAttempt(await submitCurrent(narration, 1, 'jm-reference-720p'))
  assertSubmission(narration, first, {
    text: NARRATION_SEGMENTS[0]!.text,
    durationSec: 5,
    resolution: '720p',
  })

  seedGeneratedArtifact(narration, first)
  await reviewAndConfirmGenerated(narration, 0, NARRATION_SEGMENTS[0]!.text)
  const tail = await extractGeneratedTail(narration, first.artifact!.platformVersionId)
  assert.equal(tail.cache_ready, true)
  assert.ok(tail.cache)
  assert.equal(tail.cache.source_sha256, first.artifact!.digest)
  assert.match(tail.cache.image_sha256, /^[a-f0-9]{64}$/u)
  const second = attemptOfAttempt(await submitCurrent(narration, 2, 'jm-reference-480p'))
  assertSubmission(narration, second, {
    text: NARRATION_SEGMENTS[1]!.text,
    durationSec: 6,
    resolution: '480p',
    tailDigest: tail.cache.image_sha256,
  })
  assert.equal(submitOperations(narration), 2)
  const budget = await readBudget(narration)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.ledger_entries.filter((entry) => entry.kind === 'settle').length, 2)
})

test('HappyWan 带看三段均为 480p，同装传首段上衣版本，换装沿用人物与音色', async () => {
  const tour = await tourBase(env, 'jm-profile-tour', {
    outfits: [
      { outfit_mode: 'base' },
      { outfit_mode: 'base' },
      { outfit_mode: 'custom', outfit_custom: '深蓝色工装' },
    ],
    modelParameters: { generateAudio: true, watermark: true },
  })
  seedHappyWanProfile(tour)
  const tourAttempt = attemptOfAttempt(await submitCurrent(tour, 1, 'jm-reference-tour'))
  assertSubmission(tour, tourAttempt, {
    text: TOUR_SEGMENTS[0]!.text,
    durationSec: 24,
    resolution: '480p',
  })
  seedGeneratedArtifact(tour, tourAttempt)
  await reviewAndConfirmGenerated(tour, 0, TOUR_SEGMENTS[0]!.text)
  const wardrobe = await extractTourWardrobe(tour, tourAttempt.artifact!.platformVersionId)
  const same = attemptOfAttempt(await submitCurrent(tour, 2, 'jm-profile-same'))
  assertSubmission(tour, same, {
    text: TOUR_SEGMENTS[1]!.text,
    durationSec: 22,
    resolution: '480p',
    wardrobe: wardrobe.extraction,
  })
  assert.equal(same.continuity?.previousVersionId, tourAttempt.versionId)
  seedGeneratedArtifact(tour, same)
  await reviewAndConfirmGenerated(tour, 1, TOUR_SEGMENTS[1]!.text)
  const changed = attemptOfAttempt(await submitCurrent(tour, 3, 'jm-profile-changed'))
  assertSubmission(tour, changed, { text: TOUR_SEGMENTS[2]!.text, durationSec: 20, resolution: '480p' })
  for (const attempt of [same, changed]) {
    assert.equal(attempt.references[0]!.platformVersionId, tourAttempt.references[0]!.platformVersionId)
    assert.equal(attempt.references[0]!.digest, tourAttempt.references[0]!.digest)
  }
  assert.equal(changed.continuity?.previousVersionId, same.versionId)
  assert.ok(changed.prompt.includes('本段唯一服装：深蓝色工装。'))
  assert.ok(!changed.prompt.includes('【跨段服装】'))
})

test('未声明 draft 的异步档案丢回执后并发查同一单，只激活一个版本并结算一次', async () => {
  const base = await narrationBase(env, 'jm-profile-replay', { profileKey: GENERATION_ASYNC_PROFILE })
  seedHappyWanProfile(base)
  base.models.loseNextResponseAfterCommit()
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'jm-profile-lost'))
  assert.equal(pending.status, 'pending')
  assert.ok(lookupRequests(base) > 0)
  assert.ok(pending.invocationId && pending.providerRequestId)
  const refresh = async () =>
    attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
  const results = await Promise.all([refresh(), refresh()])
  const final = await refresh()
  assert.ok(final.versionId)
  for (const result of [...results, final]) {
    assert.equal(result.status, 'succeeded')
    assert.equal(result.invocationId, pending.invocationId)
    assert.equal(result.providerRequestId, pending.providerRequestId)
    assert.equal(result.versionId, final.versionId)
    assert.equal(result.versionNumber, 1)
  }
  await assertSettledOnce(base)
})

test('成片已激活但用量回执串单，原单明细恢复后重复刷新只结算一次', async () => {
  const base = await narrationBase(env, 'jm-usage-repair', { profileKey: GENERATION_ASYNC_PROFILE })
  seedHappyWanProfile(base)
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'jm-usage-repair'))
  assert.ok(pending.invocationId && pending.providerRequestId)
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  const refresh = async () =>
    attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
  base.models.setUsageOverride(invocation.usageId, { usageId: 'usage_other' })
  const completed = await refresh()
  assert.equal(completed.status, 'succeeded')
  assert.equal(completed.versionNumber, 1)
  const held = await readBudget(base)
  assert.equal(held.requests[0]?.review_reason, 'usage_reference_mismatch')
  assert.equal(held.reserved_total, 500)
  assert.equal(held.actual_spent_total, 0)

  base.models.setUsageOverride(invocation.usageId, undefined)
  assert.equal((await refresh()).versionId, completed.versionId)
  assert.equal((await refresh()).providerRequestId, pending.providerRequestId)
  await assertSettledOnce(base, invocation.usageId)
})

for (const action of ['refresh', 'cancel'] as const) {
  test(`JM-010 ${action === 'refresh' ? '查单' : '取消'}收到其他模型的回执时保留原单和预留，正确回执只入账一次`, async () => {
    const base = await narrationBase(env, `jm-mismatch-${action}`, { profileKey: GENERATION_ASYNC_PROFILE })
    seedHappyWanProfile(base)
    const pending = attemptOfAttempt(await submitCurrent(base, 1, `jm-original-${action}`))
    assert.ok(pending.invocationId && pending.providerRequestId)
    const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
    assert.ok(invocation)
    const refresh = async () =>
      attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
    invocation.modelId = 'other-video-model'
    if (action === 'refresh') invocation.providerRequestId = 'provider-other'
    const mismatch = action === 'refresh' ? await refresh() : attemptOfAttempt(await stopGeneration(base, {}))
    assert.equal(mismatch.status, 'uncertain')
    assert.equal(mismatch.errorCode, 'MODEL_INVOCATION_MISMATCH')
    assert.equal(mismatch.invocationId, pending.invocationId)
    assert.equal(mismatch.providerRequestId, pending.providerRequestId)
    assert.equal(mismatch.versionId, null)
    const held = await readBudget(base)
    assert.equal(held.reserved_total, 500)
    assert.equal(held.actual_spent_total, 0)
    assert.equal(held.requests[0]?.status, 'review_required')

    invocation.modelId = pending.modelId
    invocation.providerRequestId = pending.providerRequestId
    if (action === 'cancel') base.models.setUsageOverride(invocation.usageId, { state: 'released' })
    const recovered = await refresh()
    assert.equal(recovered.status, action === 'refresh' ? 'succeeded' : 'cancelled')
    assert.equal(recovered.providerRequestId, pending.providerRequestId)
    assert.equal(recovered.versionNumber, action === 'refresh' ? 1 : null)
    assert.equal((await refresh()).versionId, recovered.versionId)
    const budget = await readBudget(base)
    assert.equal(budget.reserved_total, 0)
    assert.equal(budget.actual_spent_total, action === 'refresh' ? 80 : 0)
    assert.deepEqual(
      budget.ledger_entries
        .map((entry) => entry.kind)
        .filter((kind) => kind === 'settle' || kind === 'release'),
      [action === 'refresh' ? 'settle' : 'release'],
    )
    assert.equal(budget.reconciliation.balanced, true)
    assert.equal(submitOperations(base), 1)
  })
}

test('终态回执暂缺用量号，原调用补号后并发刷新只结算一次', async () => {
  const base = await narrationBase(env, 'jm-late-usage')
  seedHappyWanProfile(base)
  base.models.omitNextInvocationUsageId()
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'jm-late-usage'))
  assert.equal(first.status, 'succeeded')
  assert.ok(first.invocationId && first.providerRequestId && first.versionId)
  const invocation = base.models.invocation(base.group.namespace, first.invocationId)
  assert.ok(invocation)
  const refresh = async () => attemptOfAttempt(await refreshGeneration(base, { attemptId: first.attemptId }))
  invocation.providerRequestId = 'provider-other'
  assert.equal((await refresh()).providerRequestId, first.providerRequestId)
  const held = await readBudget(base)
  assert.equal(held.actual_spent_total, 0)
  assert.equal(held.reserved_total, 500)
  assert.equal(held.requests[0]?.status, 'review_required')
  invocation.providerRequestId = first.providerRequestId
  const usageId = invocation.usageId
  invocation.usageId = 'usage_other'
  await refresh()
  const unverified = await readBudget(base)
  assert.equal(unverified.requests[0]?.usage_id, null)
  assert.equal(unverified.reserved_total, 500)
  invocation.usageId = usageId
  for (const result of await Promise.all([refresh(), refresh()])) {
    assert.equal(result.versionId, first.versionId)
    assert.equal(result.versionNumber, 1)
  }
  await assertSettledOnce(base, invocation.usageId)
})

test('JM-WATERMARK 同项目新任务显式选 Seedance，旧 HappyWan 单按原渠道刷新，故障不跨档重发', async () => {
  const { GENERATION_MODEL_ID, GENERATION_PROFILE } = await import('./support/jm-010-generation-fixtures.mts')
  const { createTask, taskOf, applyLibrary } = await import('./support/jm-http-flow.mts')
  const { createReadyLibrary } = await import('./support/jm-http-fixtures.mts')
  const { seedJmPricingRules } = await import('./support/jm-009-http-fixtures.mts')
  const base = await narrationBase(env, 'jm-channel-switch', { profileKey: GENERATION_ASYNC_PROFILE })
  seedHappyWanProfile(base)
  const old = attemptOfAttempt(await submitCurrent(base, 1, 'keep-old-channel'))
  assert.equal(old.status, 'pending')
  const { ctx, group, project, models } = base
  await seedJmPricingRules(
    { ctx, group, project, simulator: models },
    { rate720: 100, rate480: 50, model: GENERATION_MODEL_ID },
  )
  const library = await createReadyLibrary(ctx, group, { name: '合成切换素材' })
  async function newTask(name: string) {
    const task = taskOf(
      await createTask(ctx, group, project.id, {
        name,
        kind: 'narration',
        script: NARRATION_SEGMENTS[0]!.text,
        scene: '合成场景',
        speed: 4,
        budget: 5000,
        segments: NARRATION_SEGMENTS.slice(0, 1),
        modelProfileKey: GENERATION_PROFILE,
        modelParameters: { prompt: '合成提示', durationSec: 5 },
      }),
      201,
    )
    const applied = taskOf(
      await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id }),
      200,
    )
    return { ...base, task: applied, modelId: GENERATION_MODEL_ID, profileKey: GENERATION_PROFILE }
  }
  const fresh = attemptOfAttempt(await submitCurrent(await newTask('新渠道'), 1, 'explicit-seedance'))
  assert.equal(fresh.status, 'succeeded')
  assert.equal(models.invocation(group.namespace, fresh.invocationId!)?.provider, 'seedance')
  const resumed = attemptOfAttempt(await refreshGeneration(base, { attemptId: old.attemptId }))
  assert.equal(resumed.status, 'succeeded')
  assert.equal(resumed.invocationId, old.invocationId)
  assert.equal(models.invocation(group.namespace, resumed.invocationId!)?.provider, 'happywan')
  const failure = await newTask('新渠道失败')
  models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const uncertain = attemptOfAttempt(await submitCurrent(failure, 1, 'no-fallback'))
  assert.equal(uncertain.status, 'uncertain')
  await refreshGeneration(failure, { attemptId: uncertain.attemptId })
  assert.deepEqual(
    invocationSubmitBodies(base).map((b) => b.profileKey),
    [GENERATION_ASYNC_PROFILE, GENERATION_PROFILE, GENERATION_PROFILE],
  )
})

test('OPT-JIMENG 口播提交仅携带档案声明的参数，不支持的模式和超时长均拒绝', async () => {
  const { generationParameters } = (await import(
    new URL('../dist/jm/generation-plan.js', import.meta.url).href
  )) as typeof import('../src/jm/generation-plan.ts')
  const model: import('../src/mp-005-views.ts').ModelCapabilityView = {
    provider: 'jimeng',
    purpose: 'video.generate',
    profileKey: 'local',
    displayName: '本机',
    modelId: 'seedance2.0mini',
    configVersion: 1,
    available: true,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    unavailableReason: null,
    rateLimit: null,
    capabilities: ['video.generate'],
    parameters: {
      prompt: { type: 'string', required: false },
      durationSec: { type: 'integer', min: 4, max: 7, required: false },
    },
    generation: {
      kinds: ['video'],
      resolutions: ['720p'],
      aspectRatios: ['9:16'],
      workflows: [],
      referenceRoles: ['reference', 'audio_reference'],
      maxCount: 1,
      maxReferences: 2,
      modes: ['multimodal2video'],
    },
  }
  const task = { id: 'task', modelParameters: {} }
  const plan: import('../src/jm/generation-plan.ts').GenerationPlan = {
    prompt: '合成',
    durationSec: 6,
    resolution: '720p',
    aspectRatio: '9:16',
    mode: 'standard',
    continuity: null,
    references: [
      {
        role: 'reference',
        label: 'person',
        mediaType: 'image/png',
        digest: 'image',
        platformVersionId: 'image',
      },
      {
        role: 'audio_reference',
        label: 'voice',
        mediaType: 'audio/wav',
        digest: 'audio',
        platformVersionId: 'voice',
      },
    ],
  }
  assert.deepEqual(generationParameters(task, model, plan), { prompt: '合成', durationSec: 6 })
  assert.throws(() => generationParameters(task, model, { ...plan, durationSec: 8 }))
  assert.throws(() => generationParameters(task, model, { ...plan, resolution: '480p', mode: 'draft' }))
  assert.throws(() =>
    generationParameters(
      task,
      { ...model, generation: { ...model.generation!, modes: ['text2video'] } },
      plan,
    ),
  )
})
