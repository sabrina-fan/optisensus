import { formatCny } from '../../src/cny.ts'
import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { openingIdFor, type PermissionContext } from './permissions-http-flow.mts'
import { createTask, getTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { seedBaseProfiles, setBudget, type NarrationBase } from './jm-http-narration-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'

const BUDGET_SCRIPT =
  '欢迎来到今天的费用估算与预算控制合成测试，我们先说明本次分段报价的规则。' +
  '第一段按七二零分辨率普通模式计算参考费用，并记录当前的报价签名摘要。' +
  '第二段按四八零分辨率样片模式计算后续费用，支持独立预留、取消释放与结算。' +
  '修改分段时长或模型参数后必须重新报价，并且旧报价签名不能再继续提交预留。' +
  '当额度不足或回执异常待核对时，系统必须暂停下一次付费提交并保持账本一致。'

type BudgetRowView = {
  index: number
  duration: number
  profile: { resolution: string; aspect_ratio: string; mode: string; reference_mode: string }
  quote_signature: string
  pricing_status: 'configured' | 'unverified'
  pricing_rule_id: string | null
  pricing_rule_version: number | null
  rate_per_second: number | null
  estimated_amount: number | null
  reserved_amount: number
  actual_spent_amount: number
  gross_settled_amount: number
  reversed_amount: number
  remaining_estimate_amount: number | null
  state: string
  active_request_id: string | null
  reservation_id: string | null
  review_reason: string | null
  provider_request_id: string | null
  can_reserve: boolean
  basis: string
  pause_reason: string | null
}

export type BudgetRequestView = {
  idempotency_key: string
  segment_index: number
  duration_sec: number
  resolution: string
  mode: string
  quote_signature: string
  pricing_rule_id: string
  pricing_rule_version: number
  rate_per_second: number
  reservation_id: string | null
  status: string
  estimated_amount: number
  reserved_amount: number
  settled_amount: number
  reversed_amount: number
  measured_quantity: number | null
  execution_id: string | null
  usage_id: string | null
  provider_request_id: string | null
  review_reason: string | null
  release_reason: string | null
  settled_at: string | null
  released_at: string | null
}

export type BudgetView = {
  credit_plan?: {
    limit: number
    committed: number | null
    remaining_estimate: number | null
    shortfall: number | null
    rows: { index: number; estimated: number | null; remaining: number | null }[]
  } | null
  unit: 'provider_fee_micros'
  pricing_status: 'configured' | 'partial' | 'unverified'
  estimated_remaining: number | null
  reserved_total: number
  actual_spent_total: number
  gross_settled_total: number
  reversed_total: number
  estimated_total: number | null
  task_budget: number
  task_budget_shortfall: number | null
  account: {
    model: string
    unit: string
    limit_amount: number
    reserved_amount: number
    settled_amount: number
    reversed_amount: number
    available_amount: number
  } | null
  account_shortfall: number | null
  shortfall: number | null
  paused: boolean
  pause_reason: string | null
  pause_message: string | null
  rows: BudgetRowView[]
  requests: BudgetRequestView[]
  ledger_entries: {
    kind: string
    reserved_delta: number
    settled_delta: number
    reversed_delta: number
    idempotency_key: string
    reason: string | null
  }[]
  reconciliation: {
    balanced: boolean
    ledger_reserved_total: number
    ledger_settled_total: number
    ledger_reversed_total: number
    ledger_net_total: number
    task_reserved_total: number
    task_settled_total: number
    task_reversed_total: number
    task_net_total: number
    diff_reserved: number
    diff_settled: number
    diff_reversed: number
    entry_count: number
  }
}

export async function budgetTestBase(
  ctx: PermissionContext,
  simulator: Mp005Simulator,
  slug: string,
  accountLimit = 5000,
): Promise<NarrationBase> {
  const group = await createSyntheticGroup(ctx, `jm-009-${slug}`, 'jm')
  seedBaseProfiles(simulator, group.namespace)
  await setBudget(ctx, group, 'synthetic-video-v1', 'provider_fee_micros', accountLimit)
  const project = await createNamedProject(ctx, group, `JM-009 ${slug} 合成项目`)
  return { ctx, group, project, simulator }
}

export async function seedJmPricingRules(
  base: NarrationBase & { entitlementId?: string },
  rates: { rate720: number; rate480: number; model?: string; cny?: boolean },
): Promise<void> {
  const model = rates.model ?? 'synthetic-video-v1'
  const url = `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/jm/usage/pricing-rules`
  for (const [taskKind, estimateAmount] of [
    ['jm_video_720p', rates.rate720],
    ['jm_video_480p', rates.rate480],
  ] as const) {
    const res = await base.ctx.client.request(url, {
      method: 'POST',
      cookie: base.group.account.cookie,
      body: {
        entitlementId: base.entitlementId ?? openingIdFor(base.group.namespace),
        taskKind,
        operation: 'video.generate',
        model,
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount,
            ...(rates.cny ? { estimateAmountCny: formatCny(BigInt(estimateAmount)) } : {}),
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    })
    assert.equal(res.status, 201, `创建价目规则失败: ${res.text}`)
  }
}

export async function setTwoTenSecondSegments(
  base: NarrationBase,
  taskId: string,
  expectedVersion: number,
  segments: readonly Record<string, unknown>[],
  secondDuration = 10,
) {
  const segPath = `${jmTaskPath(base.group, base.project.id)}/${taskId}/segments`
  const res = await jmSend(base.ctx, base.group, 'PUT', segPath, {
    expectedVersion,
    segments: [
      { ...segments[0], duration: 10 },
      { ...segments[1], duration: secondDuration },
    ],
  })
  return taskOf(res, 200)
}

export async function createBudgetTask(base: NarrationBase, overrides: Record<string, unknown> = {}) {
  const response = await createTask(base.ctx, base.group, base.project.id, {
    name: '合成费用预算任务',
    kind: 'narration',
    script: BUDGET_SCRIPT,
    scene: '安静的米色客厅',
    speed: 4,
    budget: 2000,
    duration_source: 'text',
    expected_seconds: 38,
    modelProfileKey: 'video-primary',
    modelParameters: { prompt: '合成预算提示', ratio: '720p' },
    ...overrides,
  })
  return taskOf(response, 201)
}

function budgetPath(base: NarrationBase, taskId: string, suffix = ''): string {
  return `${jmTaskPath(base.group, base.project.id)}/${taskId}/budget${suffix}`
}

export function getBudget(base: NarrationBase, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', budgetPath(base, taskId))
}

export function putTaskBudget(base: NarrationBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'PUT', budgetPath(base, taskId), body)
}

export function reserveBudget(base: NarrationBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', budgetPath(base, taskId, '/reserve'), body)
}

export function releaseBudget(
  base: NarrationBase,
  taskId: string,
  requestId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    budgetPath(base, taskId, `/requests/${requestId}/release`),
    body,
  )
}

export function markBudgetReview(
  base: NarrationBase,
  taskId: string,
  requestId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    budgetPath(base, taskId, `/requests/${requestId}/mark-review`),
    body,
  )
}

export function settleBudget(
  base: NarrationBase,
  taskId: string,
  requestId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', budgetPath(base, taskId, `/requests/${requestId}/settle`), body)
}

export function reverseBudget(
  base: NarrationBase,
  taskId: string,
  requestId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    budgetPath(base, taskId, `/requests/${requestId}/reverse`),
    body,
  )
}

export function budgetOf(response: ApiResponse, status = 200): BudgetView {
  assert.equal(response.status, status, `预算响应异常: ${response.text}`)
  assertNoBudgetLeak(response)
  const body = response.body as { status?: string; budget?: BudgetView }
  assert.equal(body.status, 'ok')
  assert.ok(body.budget)
  return body.budget
}

export type BudgetGenerationAttempt = {
  attemptId: string
  status: string
  invocationId: string | null
  providerRequestId: string | null
  versionId: string | null
}

export async function applyBudgetLibrary(base: NarrationBase, taskId: string) {
  const library = await createReadyLibrary(base.ctx, base.group, { name: 'JM-009 合成授权素材' })
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${taskId}/apply-library`,
    { libraryId: library.id },
  )
  return taskOf(response, 200)
}

export async function submitBudgetGeneration(
  base: NarrationBase,
  taskId: string,
  segmentIndex: number,
  idempotencyKey: string,
): Promise<BudgetGenerationAttempt> {
  const task = taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200)
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${taskId}/generation/submit`,
    { segmentIndex, expectedVersion: task.version, idempotencyKey },
  )
  assert.equal(response.status, 200, `提交生成失败: ${response.text}`)
  const body = response.body as { attempt?: BudgetGenerationAttempt }
  assert.ok(body.attempt, `生成响应缺少 attempt: ${response.text}`)
  return body.attempt
}

export async function refreshBudgetGeneration(
  base: NarrationBase,
  taskId: string,
  attemptId?: string,
): Promise<BudgetGenerationAttempt> {
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${taskId}/generation/refresh`,
    attemptId === undefined ? {} : { attemptId },
  )
  assert.equal(response.status, 200, `刷新生成失败: ${response.text}`)
  const body = response.body as { attempt?: BudgetGenerationAttempt }
  assert.ok(body.attempt, `刷新响应缺少 attempt: ${response.text}`)
  return body.attempt
}

export function realUsageIdOf(attempt: BudgetGenerationAttempt): string {
  assert.ok(attempt.invocationId, '生成记录缺少真实 invocationId')
  return `usage_${attempt.invocationId}`
}

function assertNoBudgetLeak(response: ApiResponse): void {
  for (const forbidden of ['ownerNamespace', 'accountId', 'readGrant', 'writeGrant', 'signingSecret']) {
    assert.ok(!response.text.includes(forbidden), `JM-009 响应不得泄露 ${forbidden}`)
  }
}
