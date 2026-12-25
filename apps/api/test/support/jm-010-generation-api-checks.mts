import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { assertJmError } from './jm-http-flow.mts'
import type { BudgetView, BudgetRequestView } from './jm-009-http-fixtures.mts'
import {
  createNarrationBase,
  createTourGenerationBase,
  currentTask,
  NARRATION_SEGMENTS,
  replaceGeneration,
  submitGeneration,
  type GenerationAttemptView,
  type GenerationBase,
  type NarrationBaseOptions,
  type TourGenerationBaseOptions,
} from './jm-010-generation-fixtures.mts'

export const FIRST_TWO_SEGMENTS = NARRATION_SEGMENTS.slice(0, 2)

export function apiContext(env: ApiHttpTestEnvironment): PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export function modelsOf(
  env: ApiHttpTestEnvironment,
): NonNullable<ApiHttpTestEnvironment['modelsSimulator']> {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  return env.modelsSimulator
}

function mediaOf(env: ApiHttpTestEnvironment): NonNullable<ApiHttpTestEnvironment['simulator']> {
  assert.ok(env.simulator, '测试环境缺少媒体模拟器')
  return env.simulator
}

export async function narrationBase(
  env: ApiHttpTestEnvironment,
  label: string,
  options: NarrationBaseOptions = {},
): Promise<GenerationBase> {
  return createNarrationBase({
    ctx: apiContext(env),
    platform: env.platform,
    models: modelsOf(env),
    media: mediaOf(env),
    label,
    options,
  })
}

export async function tourBase(
  env: ApiHttpTestEnvironment,
  label: string,
  options: TourGenerationBaseOptions = {},
): Promise<GenerationBase> {
  return createTourGenerationBase({
    ctx: apiContext(env),
    platform: env.platform,
    models: modelsOf(env),
    media: mediaOf(env),
    label,
    options,
  })
}

export async function submitCurrent(base: GenerationBase, segmentIndex: number, idempotencyKey: string) {
  const task = await currentTask(base)
  return submitGeneration(base, {
    segmentIndex,
    expectedVersion: task.version,
    idempotencyKey,
  })
}

export async function replaceCurrent(base: GenerationBase, segmentIndex: number, idempotencyKey: string) {
  const task = await currentTask(base)
  return replaceGeneration(base, {
    segmentIndex,
    expectedVersion: task.version,
    idempotencyKey,
  })
}

export async function assertSubmitBlocked(
  base: GenerationBase,
  segmentIndex: number,
  idempotencyKey: string,
  expectedStatus: number,
  expectedCode: string,
): Promise<void> {
  assertJmError(
    await submitCurrent(base, segmentIndex, idempotencyKey),
    base.group,
    expectedStatus,
    expectedCode,
  )
}

export function requestsOf(budget: BudgetView, segmentIndex: number): BudgetRequestView[] {
  return budget.requests.filter((request) => request.segment_index === segmentIndex)
}

export function assertLatestSettled(
  budget: BudgetView,
  segmentIndex: number,
  expected: {
    resolution: '480p' | '720p' | '1080p'
    mode: 'standard' | 'draft'
    estimated: number
    measured: number
  },
): BudgetRequestView {
  assert.equal(budget.reconciliation.balanced, true, '预算账本应保持平衡')
  const requests = requestsOf(budget, segmentIndex)
  assert.ok(requests.length > 0, `第${segmentIndex}段缺少预算请求`)
  const request = requests.at(-1)!
  assert.equal(request.status, 'settled')
  assert.equal(request.resolution, expected.resolution)
  assert.equal(request.mode, expected.mode)
  assert.equal(request.estimated_amount, expected.estimated)
  assert.equal(request.reserved_amount, 0)
  assert.equal(request.settled_amount, expected.measured)
  assert.equal(request.measured_quantity, expected.measured)
  assert.equal(request.reversed_amount, 0)
  return request
}

export function assertArtifact(
  attempt: GenerationAttemptView,
  expected: { width?: number; height?: number },
): void {
  assert.ok(attempt.artifact, '缺少生成产物记录')
  assert.equal(attempt.artifact.mediaType, 'video/mp4')
  assert.equal(attempt.artifact.digest.length, 64)
  assert.ok(attempt.artifact.byteSize > 0)
  assert.ok(attempt.artifact.platformVersionId.length > 0)
  if (expected.width !== undefined) assert.equal(attempt.artifact.width, expected.width)
  if (expected.height !== undefined) assert.equal(attempt.artifact.height, expected.height)
}

export function assertNormalizedGenerationParameters(
  parameters: Record<string, unknown>,
  draft: boolean,
): void {
  assert.equal(parameters.draft, draft)
  assert.equal(parameters.omniReferenceTaskType, 'reference')
}
