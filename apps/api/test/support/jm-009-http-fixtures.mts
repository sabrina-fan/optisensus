import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import { seedBaseProfiles, setBudget, type NarrationBase } from './jm-http-narration-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'

export const BUDGET_SCRIPT =
  '欢迎来到今天的费用估算与预算控制合成测试，我们先说明本次分段报价的规则。' +
  '第一段按七二零分辨率普通模式计算参考费用，并记录当前的报价签名摘要。' +
  '第二段按四八零分辨率样片模式计算后续费用，支持独立预留、取消释放与结算。' +
  '修改分段时长或模型参数后必须重新报价，并且旧报价签名不能再继续提交预留。' +
  '当额度不足或回执异常待核对时，系统必须暂停下一次付费提交并保持账本一致。'

export type BudgetRowView = {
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
}

export type BudgetView = {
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
  base: NarrationBase,
  rates: { rate720: number; rate480: number; model?: string },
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
        taskKind,
        operation: 'video.generate',
        model,
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount,
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    })
    assert.equal(res.status, 201, `创建价目规则失败: ${res.text}`)
  }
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

export function assertNoBudgetLeak(response: ApiResponse): void {
  for (const forbidden of ['ownerNamespace', 'accountId', 'readGrant', 'writeGrant', 'signingSecret']) {
    assert.ok(!response.text.includes(forbidden), `JM-009 响应不得泄露 ${forbidden}`)
  }
}
