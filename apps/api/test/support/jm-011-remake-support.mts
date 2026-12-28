import { openingIdFor } from './permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { narrationBase } from './jm-010-generation-api-checks.mts'
import {
  currentTask,
  generationOf,
  getGeneration,
  readBudget,
  segmentBaseOf,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import type { SegmentBase, SegmentState } from './jm-013-segment-review-fixtures.mts'
import { LINE, readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { composeFinalOk, taskVersionOf, uploadReviewedClip } from './jm-014-composition-fixtures.mts'
import { setBudget } from './jm-http-narration-fixtures.mts'

const SPEECH_BUDGET_LIMIT = 5_000_000

async function seedSpeechBudget(base: GenerationBase): Promise<void> {
  await setBudget(base.ctx, base.group, 'synthetic-speech-v1', 'provider_fee_micros', SPEECH_BUDGET_LIMIT)
  await setBudget(
    base.ctx,
    base.group,
    'synthetic-speech-analysis-v1',
    'provider_fee_micros',
    SPEECH_BUDGET_LIMIT,
  )
  const url = `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/jm/usage/pricing-rules`
  for (const [operation, model] of [
    ['speech.transcribe', 'synthetic-speech-v1'],
    ['speech.analyze', 'synthetic-speech-analysis-v1'],
  ] as const) {
    const response = await base.ctx.client.request(url, {
      method: 'POST',
      cookie: base.group.account.cookie,
      body: {
        entitlementId: openingIdFor(base.group.namespace),
        taskKind: 'speech',
        operation,
        model,
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount: 100,
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    })
    assert.equal(response.status, 201, `创建语音价目规则失败: ${response.text}`)
  }
}

export type ManualTaskOptions = {
  budget: number
  segments: { text: string; duration: number }[]
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function segmentOf(state: SegmentState, position: number) {
  const segment = state.segments[position]
  assert.ok(segment, `缺少第${position + 1}段状态`)
  return segment
}

export async function createManualTask(
  env: ApiHttpTestEnvironment,
  label: string,
  options: ManualTaskOptions,
): Promise<{ base: GenerationBase; segmentBase: SegmentBase }> {
  const base = await narrationBase(env, label, options)
  return { base, segmentBase: segmentBaseOf(base) }
}

export async function manualComposedBase(
  env: ApiHttpTestEnvironment,
  label: string,
  red4: Buffer,
  blue4: Buffer,
): Promise<{
  base: GenerationBase
  segmentBase: SegmentBase
  composition: Awaited<ReturnType<typeof composeFinalOk>>['composition']
  beforeState: SegmentState
}> {
  const { base, segmentBase } = await createManualTask(env, label, {
    budget: 5000,
    segments: [
      { text: LINE, duration: 4 },
      { text: LINE, duration: 4 },
    ],
  })
  await seedSpeechBudget(base)
  await uploadReviewedClip(segmentBase, 0, red4, '首段红4秒.mp4')
  await uploadReviewedClip(segmentBase, 1, blue4, '第二段蓝4秒.mp4')
  const beforeState = await readSegmentState(segmentBase)
  assert.equal(beforeState.segments[0]!.state, 'passed')
  assert.equal(beforeState.segments[1]!.state, 'passed')
  const version = await taskVersionOf(segmentBase)
  const composed = await composeFinalOk(segmentBase, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assert.equal(composed.composition.status, 'current')
  assert.equal(composed.state.currentCompositionId, composed.composition.compositionId)
  return { base, segmentBase, composition: composed.composition, beforeState }
}

export async function assertPreviewNoSideEffects(
  base: GenerationBase,
  taskBeforeVersion: number,
): Promise<void> {
  const task = await currentTask(base)
  assert.equal(task.version, taskBeforeVersion, '预览不得修改任务版本')
  assert.equal(task.spent, 0)
  const generation = generationOf(await getGeneration(base))
  assert.deepEqual(generation.attempts, [])
  const budget = await readBudget(base)
  assert.equal(budget.requests.length, 0)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(submitOperations(base), 0)
}
