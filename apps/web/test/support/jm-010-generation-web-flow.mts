import { cnyFromMicros } from '../../lib/cny.ts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { expect, type Page, type Response } from '@playwright/test'
import type { JmGenerationAttempt, JmGenerationView } from '../../lib/jm-generation-types.ts'
import { syntheticPng } from '../../../api/test/support/jm-006-http-fixtures.mts'
import { jmGeneratedBytes } from '../../../api/test/support/mp-005-simulator-generation.mts'
import type {
  SimGenerationConfig,
  SimParameterField,
} from '../../../api/test/support/mp-005-simulator-types.mts'
import { budgetEntitlementId } from './model-budget-web-api.mts'
import { expectNotice, waitNarrationPage } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { permissionApiRequest, type ApiResult } from './permissions-web-api.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'

export type GenerationEnvelope = {
  status: string
  generation: JmGenerationView
  attempt: JmGenerationAttempt | null
  replayed?: boolean
}

export const WEB_GEN_PROFILE = 'video-generation'
export const WEB_GEN_ASYNC_PROFILE = 'video-async'
const WEB_GEN_MODEL_ID = 'vendor-l-seedance-jm-generated-v1'
const WEB_GEN_ASYNC_MODEL_ID = WEB_GEN_MODEL_ID
const WEB_GEN_RATE_720 = 100
const WEB_GEN_RATE_480 = 50
const WEB_GEN_ACCOUNT_LIMIT = 5_000_000
export const WEB_GEN_SEGMENT_1 = '我们先介绍今天的合成口播主题与拍摄场景。'
export const WEB_GEN_SEGMENT_2 = '接着延续第一段尾帧继续完成整段口播讲述。'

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

export function seedTourProgressProfile(services: NarrationWebServices) {
  services.simulator.seedProfile(services.namespace, {
    purpose: 'video.generate',
    profileKey: 'tour-progress-async',
    displayName: '合成带看异步模型',
    modelId: WEB_GEN_ASYNC_MODEL_ID,
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    providerOptions: { async: true },
    capabilities: ['video.generate', 'media.generate', 'generation.video'],
    parameters: {
      ...SEEDANCE_PARAMETERS,
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 14500 },
    },
    generation: SEEDANCE_GENERATION,
  })
}
export function seedGenerationWebProfiles(services: NarrationWebServices): void {
  const simulator = services.simulator
  simulator.seedCredential(services.namespace, {
    alias: 'vendor-seedance',
    provider: 'seedance',
    mode: 'encrypted',
    secret: 'synthetic-secret-jm-seedance',
  })
  simulator.seedProfile(services.namespace, {
    purpose: 'video.generate',
    profileKey: WEB_GEN_PROFILE,
    displayName: '合成 Seedance 主模型',
    modelId: WEB_GEN_MODEL_ID,
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    capabilities: ['video.generate', 'media.generate', 'generation.video'],
    parameters: SEEDANCE_PARAMETERS,
    generation: SEEDANCE_GENERATION,
  })
  simulator.seedProfile(services.namespace, {
    purpose: 'video.generate',
    profileKey: WEB_GEN_ASYNC_PROFILE,
    displayName: '合成 Seedance 异步模型',
    modelId: WEB_GEN_ASYNC_MODEL_ID,
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    providerOptions: { async: true },
    capabilities: ['video.generate', 'media.generate', 'generation.video'],
    parameters: SEEDANCE_PARAMETERS,
    generation: SEEDANCE_GENERATION,
  })
}

export async function ownerApi(
  services: NarrationWebServices,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResult> {
  return permissionApiRequest(services.apiBase, path, {
    method,
    cookie: services.ownerCookie,
    ...(body === undefined ? {} : { body }),
  })
}

function workspaceBase(services: NarrationWebServices): string {
  return `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm`
}

function taskBase(services: NarrationWebServices): string {
  return `${workspaceBase(services)}/projects/${services.projectId}/jm/tasks`
}

export function generationPath(services: NarrationWebServices, taskId: string, suffix = ''): string {
  return `${taskBase(services)}/${taskId}/generation${suffix}`
}

export async function seedGenerationWebUsage(
  services: NarrationWebServices,
  options?: { limit: number; ratePerSecond: number },
): Promise<void> {
  const entitlementId = await budgetEntitlementId(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    'jm',
  )
  for (const model of new Set([WEB_GEN_MODEL_ID, WEB_GEN_ASYNC_MODEL_ID])) {
    const budget = await ownerApi(services, 'PUT', `${workspaceBase(services)}/usage/budgets`, {
      entitlementId,
      userId: services.ownerUserId,
      model,
      unit: 'provider_fee_micros',
      ...(options
        ? { limitAmountCny: cnyFromMicros(options.limit) }
        : { limitAmount: WEB_GEN_ACCOUNT_LIMIT }),
    })
    assert.equal(budget.status, 200, `设置生成模型预算失败: ${budget.text}\n${services.apiOutput()}`)
    for (const [taskKind, estimateAmount] of [
      ['jm_video_720p', options?.ratePerSecond ?? WEB_GEN_RATE_720],
      ['jm_video_480p', options?.ratePerSecond ?? WEB_GEN_RATE_480],
    ] as const) {
      const rule = await ownerApi(services, 'POST', `${workspaceBase(services)}/usage/pricing-rules`, {
        entitlementId,
        taskKind,
        operation: 'video.generate',
        model,
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount,
            ...(options ? { estimateAmountCny: cnyFromMicros(estimateAmount) } : {}),
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      })
      assert.equal(rule.status, 201, `设置生成价目规则失败: ${rule.text}\n${services.apiOutput()}`)
    }
  }
}

export async function getTaskViaApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<Record<string, unknown>> {
  const response = await ownerApi(services, 'GET', `${taskBase(services)}/${taskId}`)
  assert.equal(response.status, 200, `读取任务失败: ${response.text}`)
  const task = response.body.task
  assert.ok(typeof task === 'object' && task !== null, `任务响应缺少 task: ${response.text}`)
  return task as Record<string, unknown>
}

export async function getGenerationViaApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<JmGenerationView> {
  const response = await ownerApi(services, 'GET', generationPath(services, taskId))
  assert.equal(response.status, 200, `读取生成状态失败: ${response.text}`)
  assert.equal((response.body as { status?: string }).status, 'ok')
  const generation = response.body.generation as unknown as JmGenerationView | undefined
  assert.ok(generation && Array.isArray(generation.attempts), `生成状态缺少 attempts: ${response.text}`)
  return generation
}

export type BudgetSummary = {
  ledger_entries: { kind: string; reserved_delta: number; settled_delta: number; reversed_delta: number }[]
  actual_spent_total: number
  reserved_total: number
  account: { settled_amount: number; reserved_amount: number } | null
  requests: {
    status: string
    segment_index: number
    measured_quantity: number
    settled_amount: number
    reserved_amount: number
  }[]
  reconciliation: { balanced: boolean }
}

export async function getBudgetViaApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<BudgetSummary> {
  const response = await ownerApi(services, 'GET', `${taskBase(services)}/${taskId}/budget`)
  assert.equal(response.status, 200, `读取预算失败: ${response.text}`)
  const budget = response.body.budget
  assert.ok(typeof budget === 'object' && budget !== null, `预算响应缺少 budget: ${response.text}`)
  return budget as BudgetSummary
}

type SegmentVersionSummary = {
  versionId: string
  segmentIndex: number
  versionNumber: number
  fileName: string
  sha256: string
  byteSize: number
  isActive: boolean
  confirmation: { versionId: string } | null
}

export type SegmentReviewSummary = {
  segments: {
    index: number
    activeVersionId: string | null
    state: string
    versions: SegmentVersionSummary[]
  }[]
}

export async function getSegmentReviewsViaApi(
  services: NarrationWebServices,
  taskId: string,
): Promise<SegmentReviewSummary> {
  const response = await ownerApi(services, 'GET', `${taskBase(services)}/${taskId}/segment-reviews`)
  assert.equal(response.status, 200, `读取片段复核状态失败: ${response.text}`)
  return response.body as unknown as SegmentReviewSummary
}

export async function saveSegmentsViaApi(
  services: NarrationWebServices,
  taskId: string,
  segments: { text: string; duration: number }[],
): Promise<Record<string, unknown>> {
  const task = await getTaskViaApi(services, taskId)
  const saved = await ownerApi(services, 'PUT', `${taskBase(services)}/${taskId}/segments`, {
    expectedVersion: task.version,
    segments,
  })
  assert.equal(saved.status, 200, `保存分段失败: ${saved.text}`)
  const next = saved.body.task
  assert.ok(typeof next === 'object' && next !== null, `保存分段响应缺少 task: ${saved.text}`)
  return next as Record<string, unknown>
}

export async function createGenerationTaskViaApi(
  services: NarrationWebServices,
  input: {
    name: string
    tourLibrary?: string
    budgetCny?: string
    segments: { text: string; duration: number }[]
    profileKey: string
    modelParameters?: Record<string, unknown>
  },
): Promise<string> {
  const created = await ownerApi(services, 'POST', taskBase(services), {
    name: input.name,
    kind: input.tourLibrary ? 'tour' : 'narration',
    script: input.segments.map((segment) => segment.text).join('\n'),
    scene: 'JM-010 合成场景',
    speed: 4,
    ...(input.budgetCny !== undefined
      ? { budget_cny: { currency: 'CNY', amount: input.budgetCny } }
      : { budget: 5000 }),
    segments: input.segments,
    modelProfileKey: input.profileKey,
    modelParameters: input.modelParameters
      ? { prompt: '合成默认提示', durationSec: 5, ...input.modelParameters }
      : { prompt: '合成默认提示', durationSec: 5 },
  })
  assert.equal(created.status, 201, `创建任务失败: ${created.text}`)
  const task = created.body.task as { id: string }
  const applied = await ownerApi(services, 'POST', `${taskBase(services)}/${task.id}/apply-library`, {
    libraryId: input.tourLibrary ?? services.authorizedLibraryId,
  })
  assert.equal(applied.status, 200, `套用素材库失败: ${applied.text}`)
  return task.id
}

export async function submitGenerationViaApi(
  services: NarrationWebServices,
  taskId: string,
  segmentIndex: number,
  idempotencyKey: string,
): Promise<JmGenerationAttempt> {
  const task = await getTaskViaApi(services, taskId)
  const response = await ownerApi(services, 'POST', generationPath(services, taskId, '/submit'), {
    segmentIndex,
    expectedVersion: task.version,
    idempotencyKey,
  })
  assert.equal(response.status, 200, `API 提交生成失败: ${response.text}`)
  const attempt = response.body.attempt as unknown as JmGenerationAttempt | undefined
  assert.ok(attempt, `提交生成响应缺少 attempt: ${response.text}`)
  return attempt
}

export function seedGeneratedArtifact(services: NarrationWebServices, attempt: JmGenerationAttempt): void {
  assert.ok(attempt.artifact, '生成记录缺少 artifact')
  const artifact = attempt.artifact
  const seeded = services.assets.seedUnregisteredVersion({
    ownerNamespace: services.namespace,
    versionId: artifact.platformVersionId,
    bytes: jmGeneratedBytes(artifact.platformVersionId),
    contentType: artifact.mediaType,
    fileName: `generated-${artifact.platformVersionId}.mp4`,
  })
  assert.equal(seeded, artifact.platformVersionId)
}

export function seedTailFrameFixture(services: NarrationWebServices, platformVersionId: string): void {
  assert.ok(services.mediaSimulator, '测试需要媒体模拟器')
  const digest = createHash('sha256').update(platformVersionId).digest()
  const color: [number, number, number] = [80 + (digest[0]! % 120), 100 + (digest[1]! % 100), 120]
  services.mediaSimulator.setFrameFixture(platformVersionId, {
    bytes: syntheticPng(720, 1280, color),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
}

export async function createGenerationTaskViaUi(
  page: Page,
  services: NarrationWebServices,
  tasks: { name: string; script: string },
): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill(tasks.name)
  await page.getByTestId('narration-task-script').fill(tasks.script)
  await page.getByTestId('narration-task-scene').fill('安静的米色客厅')
  await page.getByTestId('narration-task-speed').fill('4')
  await page.getByTestId('narration-task-budget').fill('5000')
  await page.getByTestId('narration-model-select').selectOption(WEB_GEN_PROFILE)
  await page.getByTestId('model-param-prompt').fill('合成默认提示')
  await page.getByTestId('model-param-durationSec').fill('5')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await page.getByTestId('narration-library-select').selectOption(services.authorizedLibraryId)
  await clickAndAwait(page, page.getByTestId('narration-apply-library'), 'POST', '/apply-library', 200)
  await expectNotice(page, 'ok', '已套用人物与音色（v2）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  return taskId!
}

export async function openGenerationTask(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<Response> {
  const generationLoaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/generation`),
  )
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
  await item.click()
  const response = await generationLoaded
  expect(response.status(), '读取生成编排状态').toBe(200)
  await expect(page.getByTestId('narration-generation-panel')).toBeVisible()
  await expect(page.getByTestId('narration-generation-loading')).toHaveCount(0)
  await expect(page.getByTestId('narration-generation-segment-1')).toBeVisible()
  return response
}

export async function reloadAndOpenGenerationTask(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<Response> {
  await page.reload({ waitUntil: 'networkidle' })
  await waitNarrationPage(page, services, true)
  return openGenerationTask(page, services, taskId)
}
