import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { openingIdFor, type PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { listModels, modelsOf, taskBody } from './jm-http-flow.mts'
import type { JmModelsView, JmTaskView } from './jm-http-types.mts'

const SECRET_MARKERS = [
  'SYNTHETIC_JM_CAPABILITY_SECRET',
  'SYNTHETIC_JM_TOKEN_MARKER',
  'SYNTHETIC_JM_KEY_MARKER',
  'synthetic-secret-jm-vendor',
]

const PRIMARY_PARAMS = {
  prompt: { type: 'string' as const, required: true, minLength: 1, maxLength: 4000 },
  duration: { type: 'integer' as const, required: false, min: 5, max: 30, default: 10 },
  durationSec: { type: 'integer' as const, required: false, min: 1, max: 30 },
  ratio: { type: 'enum' as const, required: false, enum: ['720p', '480p'], default: '720p' },
  seed: { type: 'number' as const, required: false, min: 0, max: 1 },
  muted: { type: 'boolean' as const, required: false, default: false },
  draft: { type: 'boolean' as const, required: false },
  omniReferenceTaskType: {
    type: 'enum' as const,
    required: false,
    enum: ['auto', 'reference', 'edit', 'extend'],
  },
}

export type NarrationBase = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  entitlementId?: string
  simulator: Mp005Simulator
}

function assertNoModelSecrets(response: ApiResponse, extra: readonly string[] = []): void {
  for (const marker of [...SECRET_MARKERS, ...extra, 'credentialAlias', 'providerOptions']) {
    assert.ok(!response.text.includes(marker), `模型响应不得泄露 ${marker}`)
  }
}

export async function setBudget(
  ctx: PermissionContext,
  group: SyntheticGroup & Pick<NarrationBase, 'entitlementId'>,
  model: string,
  unit: 'provider_fee_micros' | 'compute_ms',
  limitAmount: number,
): Promise<void> {
  const response = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/jm/usage/budgets`,
    {
      method: 'PUT',
      cookie: group.account.cookie,
      body: {
        entitlementId: group.entitlementId ?? openingIdFor(group.namespace),
        userId: group.account.userId,
        model,
        unit,
        limitAmount,
      },
    },
  )
  assert.equal(response.status, 200, `设置预算失败: ${response.text}`)
}

export function seedBaseProfiles(simulator: Mp005Simulator, namespace: string): void {
  simulator.seedCredential(namespace, {
    alias: 'vendor-video',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-jm-vendor',
  })
  simulator.seedProfile(namespace, {
    purpose: 'video.generate',
    profileKey: 'video-primary',
    displayName: '合成视频主模型',
    modelId: 'synthetic-video-v1',
    provider: 'http',
    credentialAlias: 'vendor-video',
    capabilities: ['video.generate'],
    parameters: PRIMARY_PARAMS,
    generation: {
      kinds: ['video'],
      aspectRatios: ['9:16', '16:9'],
      resolutions: ['480p', '720p', '1080p'],
      maxCount: 1,
      referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
      maxReferences: 8,
      workflows: [],
    },
    rateLimit: { maxRequests: 10, windowMs: 60_000 },
  })
  simulator.seedProfile(namespace, {
    purpose: 'video.generate',
    profileKey: 'video-backup',
    displayName: '合成视频备用模型',
    modelId: 'synthetic-video-v2',
    provider: 'http',
    credentialAlias: 'vendor-video',
    capabilities: ['video.generate'],
    parameters: { quality: { type: 'enum', required: true, enum: ['standard', 'high'] } },
  })
  simulator.seedProfile(namespace, {
    purpose: 'text.generate',
    profileKey: 'text-other',
    displayName: '合成文本模型',
    modelId: 'synthetic-text-v1',
    parameters: {},
  })
  simulator.seedProfile(namespace, {
    purpose: 'video.generate',
    profileKey: 'video-draft',
    displayName: '合成未发布模型',
    modelId: 'synthetic-video-draft',
    published: false,
  })
}

export function seedStatusProfiles(simulator: Mp005Simulator, namespace: string): void {
  for (const [profileKey, displayName, modelId] of [
    ['video-revoked', '合成撤权模型', 'synthetic-video-revoked'],
    ['video-expired', '合成过期模型', 'synthetic-video-expired'],
    ['video-disabled', '合成停用模型', 'synthetic-video-disabled'],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'video.generate',
      profileKey,
      displayName,
      modelId,
      provider: 'http',
      credentialAlias: 'vendor-video',
      capabilities: ['video.generate'],
      parameters: { prompt: { type: 'string', required: true } },
    })
  }
  simulator.setAuthorization(namespace, 'video-revoked', 'revoked', null)
  simulator.setAuthorization(namespace, 'video-expired', 'active', '2020-01-01T00:00:00.000Z')
  simulator.setProfileEnabled(namespace, 'video-disabled', false)
}

function findModel(models: JmModelsView, profileKey: string) {
  const model = models.models.find((entry) => entry.profileKey === profileKey)
  assert.ok(model, `缺少模型 ${profileKey}`)
  return model
}

function assertModelStatuses(models: JmModelsView): void {
  assert.equal(models.purpose, 'video.generate')
  assert.deepEqual(
    models.models.map((entry) => entry.profileKey),
    ['video-backup', 'video-disabled', 'video-expired', 'video-primary', 'video-revoked'],
  )
  const primary = findModel(models, 'video-primary')
  assert.equal(primary.available, true)
  assert.equal(primary.unavailableReason, null)
  assert.equal(primary.authorization.state, 'active')
  assert.equal(primary.authorization.authorized, true)
  assert.equal(primary.configVersion, 1)
  assert.deepEqual(primary.capabilities, ['video.generate'])
  assert.equal(primary.rateLimit?.maxRequests, 10)
  assert.equal(primary.parameters.prompt?.required, true)
  const revoked = findModel(models, 'video-revoked')
  assert.equal(revoked.available, false)
  assert.equal(revoked.unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(revoked.authorization.state, 'revoked')
  assert.equal(revoked.authorization.authorized, false)
  const expired = findModel(models, 'video-expired')
  assert.equal(expired.available, false)
  assert.equal(expired.unavailableReason, 'MODEL_AUTHORIZATION_EXPIRED')
  assert.equal(expired.authorization.authorized, false)
  const disabled = findModel(models, 'video-disabled')
  assert.equal(disabled.available, false)
  assert.equal(disabled.unavailableReason, 'MODEL_PROFILE_DISABLED')
  assert.equal(disabled.authorization.authorized, true)
}

function assertBudget(models: JmModelsView): void {
  assert.equal(models.budget.accounts.length, 2)
  const provider = models.budget.accounts.find((entry) => entry.unit === 'provider_fee_micros')
  const compute = models.budget.accounts.find((entry) => entry.unit === 'compute_ms')
  assert.equal(provider?.model, 'synthetic-video-v1')
  assert.equal(provider?.limitAmount, 5_000_000)
  assert.equal(provider?.availableAmount, 5_000_000)
  assert.equal(compute?.limitAmount, 120_000)
  assert.equal(models.budget.totals.limitAmount, 5_120_000)
  assert.equal(models.budget.totals.availableAmount, 5_120_000)
  for (const account of models.budget.accounts) {
    assert.deepEqual(Object.keys(account).sort(), [
      'availableAmount',
      'limitAmount',
      'model',
      'reservedAmount',
      'reversedAmount',
      'settledAmount',
      'unit',
      'updatedAt',
      'version',
    ])
  }
}

async function loadModels(base: NarrationBase): Promise<JmModelsView> {
  const response = await listModels(base.ctx, base.group)
  assertNoModelSecrets(response, [base.group.namespace, base.group.account.userId])
  const models = modelsOf(response)
  assertModelStatuses(models)
  assertBudget(models)
  return models
}

export async function verifyModelQueries(base: NarrationBase): Promise<JmModelsView> {
  const models = await loadModels(base)
  const { simulator, group } = base
  simulator.setAuthorization(group.namespace, 'video-primary', 'revoked', null)
  const revoked = modelsOf(await listModels(base.ctx, group))
  assert.equal(findModel(revoked, 'video-primary').unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(findModel(revoked, 'video-primary').authorization.state, 'revoked')
  simulator.setAuthorization(group.namespace, 'video-primary', 'active', null)
  const restored = modelsOf(await listModels(base.ctx, group))
  assert.equal(findModel(restored, 'video-primary').available, true)
  return models
}

export function taskCreateBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return taskBody({
    scene: '合成口播场景',
    modelProfileKey: 'video-primary',
    modelParameters: { prompt: '合成口播提示', seed: 0.5 },
    ...overrides,
  })
}

export function assertCreatedTask(task: JmTaskView): void {
  assert.equal(task.scene, '合成口播场景')
  assert.equal(task.modelProfileKey, 'video-primary')
  assert.equal(task.modelConfigVersion, 1)
  assert.deepEqual(task.modelParameters, {
    prompt: '合成口播提示',
    duration: 10,
    ratio: '720p',
    seed: 0.5,
    muted: false,
  })
  assert.equal(task.version, 1)
  assert.equal(task.libraryId, null)
  assert.equal(task.media.person, null)
}

export function updateBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '更新后的口播任务',
    script: '更新后的合成文案',
    scene: '更新后的合成场景',
    speed: 5,
    budget: 600,
    expectedVersion: 1,
    modelProfileKey: 'video-backup',
    modelParameters: { quality: 'high' },
    ...overrides,
  }
}
