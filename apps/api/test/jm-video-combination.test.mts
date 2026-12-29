import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertJmError, generateTask, listModels, modelsOf } from './support/jm-http-flow.mts'
import { reserveBudget } from './support/jm-009-http-fixtures.mts'
import { narrationBase, submitCurrent, tourBase } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  readBudget,
  submitOperations,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'
import type { JmModelView } from '../src/jm/model.ops.ts'
import { parseGenerationConfigInput } from './support/mp-005-simulator-generation-config.mts'
import type { SimGenerationConfig } from './support/mp-005-simulator-types.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    partSizeBytes: 65536,
    label: '即梦视频组合',
    media: true,
    models: true,
  })
})
after(async () => env?.stop())

function publish(base: GenerationBase, limits: Partial<SimGenerationConfig>) {
  const generation = parseGenerationConfigInput({
    kinds: ['video'],
    aspectRatios: ['9:16'],
    resolutions: ['480p', '720p'],
    referenceRoles: ['reference', 'audio_reference'],
    maxReferences: 8,
    ...limits,
  })
  assert.ok(generation)
  base.models.seedProfile(base.group.namespace, {
    purpose: 'video.generate',
    profileKey: base.profileKey,
    modelId: base.modelId,
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    capabilities: ['video.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', required: true, maxLength: 14500 },
      durationSec: { type: 'integer', required: true, min: 1, max: 30 },
      watermark: { type: 'boolean' },
      draft: { type: 'boolean' },
      omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
    },
    generation,
  })
}

async function selected(base: GenerationBase) {
  const response = await listModels(base.ctx, base.group)
  const model = modelsOf(response).models.find((entry) => entry.profileKey === base.profileKey)
  assert.ok(model)
  return model as JmModelView
}

async function blocked(base: GenerationBase) {
  const response = await submitCurrent(base, 1, 'jm-video-incompatible')
  const budget = await readBudget(base)
  assert.deepEqual(budget.ledger_entries, [])
  assert.deepEqual(budget.requests, [])
  assert.equal(submitOperations(base), 0)
  assertJmError(response, base.group, 409, 'JM_MODEL_UNAVAILABLE')
}

test('JM-003 缺音频参考的档案仍显示授权，明确标记组合不可用', async () => {
  const base = await narrationBase(env, 'jm-video-list')
  publish(base, { referenceRoles: ['reference'] })
  const model = await selected(base)
  assert.equal(model.authorization.authorized, true)
  assert.equal(model.available, false)
  assert.equal(model.unavailableReason, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED')
  base.models.setAuthorization(base.group.namespace, base.profileKey, 'revoked', null)
  assert.equal((await selected(base)).unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  assertJmError(await submitCurrent(base, 1, 'jm-video-revoked'), base.group, 403, 'JM_AUTHORIZATION_REVOKED')
  assert.deepEqual((await readBudget(base)).ledger_entries, [])
})

test('JM-010 口播缺音频参考不预留、不提交', async () => {
  const base = await narrationBase(env, 'jm-video-audio')
  publish(base, { referenceRoles: ['reference'] })
  await blocked(base)
})

test('JM-010 带看不从 480p 改为 720p，不产生预留或释放', async () => {
  const base = await tourBase(env, 'jm-video-tour')
  publish(base, { resolutions: ['720p'] })
  await blocked(base)
})

test('JM-010 预检核对后续档位，单段提交、原单重放与新预留分别判断', async () => {
  const base = await narrationBase(env, 'jm-video-partial')
  publish(base, { resolutions: ['720p'] })
  const model = await selected(base)
  assert.equal(model.available, true)
  assert.deepEqual(model.generation?.resolutions, ['720p'])
  const check = await generateTask(base.ctx, base.group, base.project, base.task.id, {
    expectedVersion: base.task.version,
  })
  assertJmError(check, base.group, 409, 'JM_MODEL_UNAVAILABLE')
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'jm-video-first'))
  assert.equal(first.resolution, '720p')
  publish(base, { aspectRatios: ['16:9'] })
  const replay = attemptOfAttempt(await submitCurrent(base, 1, 'jm-video-first'))
  assert.equal(replay.attemptId, first.attemptId)
  assert.equal(submitOperations(base), 1)
  const reservation = await reserveBudget({ ...base, simulator: base.models }, base.task.id, {
    segmentIndex: 2,
    idempotencyKey: 'jm-video-next',
  })
  assertJmError(reservation, base.group, 409, 'JM_MODEL_UNAVAILABLE')
  assert.equal((await readBudget(base)).requests.length, 1)
})

test('JM-003 无 generation 的旧档案保持原可用性，只有一个参考位的档案不能用于即梦', async () => {
  const base = await narrationBase(env, 'jm-video-legacy')
  const models = modelsOf(await listModels(base.ctx, base.group)).models
  const legacy = models.find((model) => model.profileKey === 'video-backup')
  assert.ok(legacy?.available)
  assert.equal(Object.hasOwn(legacy, 'generation'), false)
  publish(base, { maxReferences: 1 })
  assert.equal((await selected(base)).available, false)
  await blocked(base)
})

test('JM-010 口播续段要同时容纳人物、首段尾帧和音频', async () => {
  const base = await narrationBase(env, 'jm-video-tail')
  publish(base, { maxReferences: 2 })
  assert.equal((await selected(base)).available, true)
  const request = await reserveBudget({ ...base, simulator: base.models }, base.task.id, {
    segmentIndex: 2,
    idempotencyKey: 'jm-tail-reserve',
  })
  assertJmError(request, base.group, 409, 'JM_MODEL_UNAVAILABLE')
  assert.deepEqual((await readBudget(base)).ledger_entries, [])
})

test('JM-010 档案允许三秒但 Seedance 适配器不支持时，完整计划仍须在预留前拒绝', async () => {
  const base = await narrationBase(env, 'jm-video-duration', {
    segments: [{ text: '合成短口播', duration: 3 }],
  })
  await blocked(base)
})

test('JM-010 整单预检指出首个不兼容段与可选操作，不预留也不派单', async () => {
  for (const [base, segment] of [
    [await narrationBase(env, 'jm-channel-plan'), '口播第 2 段'],
    [await tourBase(env, 'jm-channel-tour'), '带看第 1 段'],
  ] as const) {
    publish(base, { resolutions: ['720p', '1080p'] })
    const response = await generateTask(base.ctx, base.group, base.project, base.task.id, {
      expectedVersion: base.task.version,
    })
    assertJmError(response, base.group, 409, 'JM_MODEL_UNAVAILABLE')
    const budget = await readBudget(base)
    assert.deepEqual(budget.ledger_entries, [])
    assert.deepEqual(budget.requests, [])
    assert.equal(submitOperations(base), 0)
    assert.equal(
      (response.body as { message: string }).message,
      `${segment}需要 480p，当前模型仅支持 720p、1080p。请改选支持 480p 的模型并重新检查。`,
    )
  }
})
