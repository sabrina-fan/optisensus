import { singlePortrait } from './jm-008-synthetic-portrait.mts'
import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { SimGenerationConfig, SimParameterField } from './mp-005-simulator-types.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { applyLibrary, createTask, getTask, taskOf } from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { seedBaseProfiles, setBudget, type NarrationBase } from './jm-http-narration-fixtures.mts'
import { seedJmPricingRules } from './jm-009-http-fixtures.mts'
import { seedSpeechProfiles } from './jm-004-http-support.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { TOUR_SEGMENTS, createTourTask, saveTour, tourRows } from './jm-007-tour-http-flow.mts'
import type { JmAuthorizationInput, JmTaskView } from './jm-http-types.mts'
import type { GenerationBase } from './jm-010-generation-types.mts'

export type {
  GenerationAttemptView,
  GenerationBase,
  GenerationReferenceView,
  GenerationView,
  TailFrameView,
} from './jm-010-generation-types.mts'
export {
  currentTask,
  extractGeneratedTail,
  extractTourWardrobe,
  invocationSubmitBodies,
  lookupRequests,
  overridePrompt,
  readBudget,
  readTailFrame,
  reviewAndConfirmGenerated,
  segmentBaseOf,
  referenceBaseOf,
  seedGeneratedArtifact,
  submitOperations,
} from './jm-010-generation-test-helpers.mts'
export {
  assertNoGenerationLeak,
  attemptFor,
  attemptOfAttempt,
  generationOf,
  generationPath,
  generationResponseOf,
  getGeneration,
  refreshGeneration,
  replaceGeneration,
  stopGeneration,
  submitGeneration,
} from './jm-010-generation-http-helpers.mts'

export const GENERATION_PROFILE = 'video-generation'
const TOUR_PROFILE = 'video-generation-tour'
export const GENERATION_ASYNC_PROFILE = 'video-async'
export const GENERATION_NO_CANCEL_PROFILE = 'video-no-cancel'
export const GENERATION_TOKENS_ONLY_PROFILE = 'video-tokens-only'
export const GENERATION_MODEL_ID = 'vendor-l-seedance-jm-generated-v1'
export const GENERATION_ASYNC_MODEL_ID = 'vendor-l-seedance-jm-generated-async-v1'
const GENERATION_NO_CANCEL_MODEL_ID = 'vendor-l-seedance-jm-generated-async-no-cancel-v1'
export const GENERATION_TOKENS_ONLY_MODEL_ID = 'vendor-l-seedance-jm-generated-tokens-v1'

export const RATE_720 = 100
export const RATE_480 = 50
const ACCOUNT_LIMIT = 5_000_000

const DEFAULT_TASK_MODEL_PARAMETERS = { prompt: '合成默认提示', durationSec: 5 }

const SEEDANCE_PARAMETERS: Record<string, SimParameterField> = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 4000 },
  durationSec: { type: 'integer', required: true, min: 1, max: 30 },
  watermark: { type: 'boolean', default: false },
  generateAudio: { type: 'boolean' },
  draft: { type: 'boolean' },
  omniReferenceTaskType: { type: 'enum', enum: ['auto', 'reference', 'edit', 'extend'] },
}

const SEEDANCE_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  aspectRatios: ['9:16', '16:9'],
  resolutions: ['480p', '720p', '1080p'],
  maxCount: 1,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  maxReferences: 8,
  workflows: [],
}

export const NARRATION_SEGMENTS = [
  { text: '合成测试第一段口播，介绍今天的主题。', duration: 5 },
  { text: '合成测试第二段口播，延续第一段尾帧。', duration: 6 },
  { text: '合成测试第三段口播，完成整段讲述。', duration: 4 },
]

function seedGenerationProfiles(simulator: Mp005Simulator, namespace: string): void {
  seedBaseProfiles(simulator, namespace)
  simulator.seedCredential(namespace, {
    alias: 'vendor-seedance',
    provider: 'seedance',
    mode: 'encrypted',
    secret: 'synthetic-secret-jm-seedance',
  })
  for (const [profileKey, modelId, usageShape] of [
    [GENERATION_PROFILE, GENERATION_MODEL_ID, undefined],
    [TOUR_PROFILE, GENERATION_MODEL_ID, undefined],
    [GENERATION_ASYNC_PROFILE, GENERATION_ASYNC_MODEL_ID, undefined],
    [GENERATION_NO_CANCEL_PROFILE, GENERATION_NO_CANCEL_MODEL_ID, undefined],
    [GENERATION_TOKENS_ONLY_PROFILE, GENERATION_TOKENS_ONLY_MODEL_ID, 'tokens-only' as const],
  ] as const) {
    simulator.seedProfile(namespace, {
      purpose: 'video.generate',
      profileKey,
      displayName: `合成 Seedance ${profileKey}`,
      modelId,
      provider: 'seedance',
      credentialAlias: 'vendor-seedance',
      capabilities: ['video.generate', 'media.generate', 'generation.video'],
      parameters:
        profileKey === TOUR_PROFILE
          ? {
              ...SEEDANCE_PARAMETERS,
              prompt: { type: 'string', required: true, minLength: 1, maxLength: 14500 },
            }
          : SEEDANCE_PARAMETERS,
      generation: SEEDANCE_GENERATION,
      ...(usageShape === undefined ? {} : { usageShape }),
    })
  }
}

function seedAllBudgets(base: Pick<NarrationBase, 'ctx' | 'group'>, limit = ACCOUNT_LIMIT): Promise<void[]> {
  return Promise.all(
    [
      GENERATION_MODEL_ID,
      GENERATION_ASYNC_MODEL_ID,
      GENERATION_NO_CANCEL_MODEL_ID,
      GENERATION_TOKENS_ONLY_MODEL_ID,
    ].map((model) => setBudget(base.ctx, base.group, model, 'provider_fee_micros', limit)),
  )
}

async function seedAllPricing(base: NarrationBase, model = GENERATION_MODEL_ID): Promise<void> {
  await seedJmPricingRules(base, { rate720: RATE_720, rate480: RATE_480, model })
}

function narrationBaseOf(base: GenerationBase): NarrationBase {
  return { ctx: base.ctx, group: base.group, project: base.project, simulator: base.models }
}

export type NarrationBaseOptions = {
  cny?: boolean
  profileKey?: string
  segments?: { text: string; duration: number }[]
  budget?: number
  pricing?: boolean
  account?: number
  applyLibrary?: boolean
  authorization?: Record<string, unknown>
  modelParameters?: Record<string, unknown>
}

export type NarrationBaseInput = {
  ctx: PermissionContext
  platform: AssetsPlatformStub
  models: Mp005Simulator
  media: Mp003Simulator
  label: string
  options?: NarrationBaseOptions
}

function modelIdForProfile(profileKey: string): string {
  if (profileKey === GENERATION_ASYNC_PROFILE) return GENERATION_ASYNC_MODEL_ID
  if (profileKey === GENERATION_NO_CANCEL_PROFILE) return GENERATION_NO_CANCEL_MODEL_ID
  if (profileKey === GENERATION_TOKENS_ONLY_PROFILE) return GENERATION_TOKENS_ONLY_MODEL_ID
  return GENERATION_MODEL_ID
}

async function seedNarrationWorkspace(input: NarrationBaseInput): Promise<{
  group: SyntheticGroup
  project: ProjectIdentity
}> {
  const options = input.options ?? {}
  const group = await createSyntheticGroup(input.ctx, input.label, 'jm')
  const project = await createNamedProject(input.ctx, group, `${input.label}项目`)
  seedGenerationProfiles(input.models, group.namespace)
  seedSpeechProfiles(input.models, group.namespace)
  if (options.account !== 0) {
    await seedAllBudgets({ ctx: input.ctx, group }, options.account ?? ACCOUNT_LIMIT)
  }
  return { group, project }
}

async function createNarrationTaskRecord(input: {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  label: string
  options: NarrationBaseOptions
  profileKey: string
}): Promise<JmTaskView> {
  const segments = input.options.segments ?? NARRATION_SEGMENTS.slice(0, 2)
  const script = segments.map((segment) => segment.text).join('\n')
  return taskOf(
    await createTask(input.ctx, input.group, input.project.id, {
      name: `${input.label}任务`,
      kind: 'narration',
      script,
      scene: '安静的米色客厅',
      speed: 4,
      ...(input.options.cny
        ? { budget_cny: { currency: 'CNY', amount: '100' } }
        : { budget: input.options.budget ?? 5000 }),
      segments,
      modelProfileKey: input.profileKey,
      modelParameters: input.options.modelParameters
        ? { ...DEFAULT_TASK_MODEL_PARAMETERS, ...input.options.modelParameters }
        : DEFAULT_TASK_MODEL_PARAMETERS,
    }),
    201,
  )
}

async function applyNarrationLibrary(input: {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  label: string
  options: NarrationBaseOptions
  base: GenerationBase
}): Promise<void> {
  if (input.options.applyLibrary === false) return
  const library = await createReadyLibrary(input.ctx, input.group, {
    name: `${input.label}音色库`,
    ...(input.options.authorization === undefined
      ? {}
      : { authorization: input.options.authorization as JmAuthorizationInput }),
  })
  const applied = await applyLibrary(input.ctx, input.group, input.project.id, input.base.task.id, {
    libraryId: library.id,
  })
  assert.equal(applied.status, 200, `套用素材库失败: ${applied.text}`)
  input.base.task = taskOf(applied, 200)
}

export async function createNarrationBase(input: NarrationBaseInput): Promise<GenerationBase> {
  const { ctx, platform, models, media, label } = input
  const options = input.options ?? {}
  const { group, project } = await seedNarrationWorkspace(input)
  const profileKey = options.profileKey ?? GENERATION_PROFILE
  const modelId = modelIdForProfile(profileKey)
  const task = await createNarrationTaskRecord({ ctx, group, project, label, options, profileKey })
  const base: GenerationBase = {
    ctx,
    group,
    project,
    platform,
    models,
    media,
    task,
    modelId,
    profileKey,
    operationOffset: models.operations.length,
    requestOffset: models.requests.length,
  }
  if (options.pricing !== false) await seedAllPricing(narrationBaseOf(base), modelId)
  await applyNarrationLibrary({ ctx, group, project, label, options, base })
  return base
}

export type TourGenerationBaseOptions = {
  person?: Buffer
  profileKey?: string
  outfits?: { outfit_mode: string; outfit_custom?: string }[]
  modelParameters?: Record<string, unknown>
}

export type TourGenerationBaseInput = {
  ctx: PermissionContext
  platform: AssetsPlatformStub
  models: Mp005Simulator
  media: Mp003Simulator
  label: string
  options?: TourGenerationBaseOptions
}

export async function createTourGenerationBase(input: TourGenerationBaseInput): Promise<GenerationBase> {
  const { ctx, platform, models, media, label } = input
  const options = input.options ?? {}
  const group = await createSyntheticGroup(ctx, label, 'jm')
  const project = await createNamedProject(ctx, group, `${label}项目`)
  seedGenerationProfiles(models, group.namespace)
  seedSpeechProfiles(models, group.namespace)
  await seedAllBudgets({ ctx, group })
  const profileKey = options.profileKey ?? TOUR_PROFILE
  const modelId = modelIdForProfile(profileKey)
  await seedAllPricing({ ctx, group, project, simulator: models }, modelId)
  const library = await createReadyLibrary(ctx, group, {
    name: `${label}人物库`,
    purpose: 'tour',
    person: options.person ?? singlePortrait(),
  })
  const tourBase = { ctx, group, project, simulator: models, platform }
  let task = await createTourTask(tourBase, {
    budget: 10000,
    modelProfileKey: profileKey,
    modelParameters: options.modelParameters
      ? { ...DEFAULT_TASK_MODEL_PARAMETERS, ...options.modelParameters }
      : DEFAULT_TASK_MODEL_PARAMETERS,
  })
  const applied = await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id })
  assert.equal(applied.status, 200, `套用带看素材库失败: ${applied.text}`)
  task = taskOf(applied, 200)
  const base: GenerationBase = {
    ctx,
    group,
    project,
    platform,
    models,
    media,
    task,
    modelId,
    profileKey,
    operationOffset: models.operations.length,
    requestOffset: models.requests.length,
  }
  if (options.outfits !== undefined) {
    const rows = tourRows()
    for (const [index, outfit] of options.outfits.entries()) {
      rows[index] = { ...rows[index], ...outfit }
    }
    const saved = await saveTour(tourBase, task.id, { expectedVersion: task.version, plan: rows })
    assert.equal(saved.status, 200, `保存带看路线失败: ${saved.text}`)
    base.task = taskOf(await getTask(ctx, group, project.id, task.id), 200)
  }
  return base
}

export { TOUR_SEGMENTS }
