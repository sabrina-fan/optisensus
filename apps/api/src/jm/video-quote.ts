import { legacyMicros } from '../budget-cny.ts'
import type { ModelQuote } from '../model-cost.ts'
import { JmError } from './errors.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import type { JmTaskRecord } from './types.ts'
import { buildPlan, generationParameters } from './generation-plan.ts'
import { mediaReady, requireAuthorizedLibrary } from './model.ops.ts'
import { invocationInputOf } from './generation-invocation.ts'
import { requireLiveModel, loadBudgetDetail } from './budget-ops-helpers.ts'
import type { JmBudgetRowView } from './budget-estimate-types.ts'
import { computeTotals } from './budget-reconcile.ts'
import { pricingStatusOf, taskBudgetUsed, sha256Hex, PAUSE_MESSAGES } from './budget-estimate.ts'
import { money } from './money.ts'

export function quoteDigest(signature: string, quote: ModelQuote) {
  return sha256Hex({
    signature,
    priceVersion: quote.priceVersion,
    amount: quote.estimatedCny,
    source: quote.priceSource ?? 'provider',
  })
}

async function plannedInput(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  row: JmBudgetRowView,
) {
  const position = task.segments.findIndex((s, i) => (s.index ?? i + 1) === row.index)
  const model = await requireLiveModel(deps, context, task)
  await requireAuthorizedLibrary(deps, context, task)
  const media = mediaReady(task, await deps.store.taskMediaFor(task.id, context.scope))
  const versions = await deps.store.segmentVersionsForTask(task.id, context.scope)
  const plan = await buildPlan({
    deps,
    context,
    task,
    segment: task.segments[position]!,
    position,
    segmentIndex: row.index,
    versions,
    media,
  })
  return invocationInputOf({
    ...plan,
    parameters: generationParameters(task, model, plan),
    modelId: model.modelId,
    profileKey: model.profileKey,
    configVersion: model.configVersion,
    modelIdempotencyKey: 'preview-' + row.quote_signature,
  })
}

function decision(task: JmTaskRecord, available: number | null, amount: number | null) {
  if (available === null) return 'BUDGET_ACCOUNT_MISSING'
  if (available <= 0 || available < (amount ?? 0)) return 'ACCOUNT_BUDGET_EXCEEDED'
  const remaining = task.budget - taskBudgetUsed(task)
  if (remaining <= 0 || remaining < (amount ?? 0)) return 'TASK_BUDGET_EXCEEDED'
  return null
}

function applyQuote(task: JmTaskRecord, row: JmBudgetRowView, available: number | null, quote: ModelQuote) {
  const amount = legacyMicros(quote.estimatedCny, undefined)
  if (!quote.priceSource && row.estimated_amount !== null && row.estimated_amount !== amount) return
  if (amount === null && quote.priceSource !== 'unknown')
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '未取得可信价格')
  setQuote(task, row, available, quote, amount)
}

export async function verifyVideoQuote(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: { segmentIndex: number; expectedPriceVersion?: string },
) {
  if (task.feeCurrency !== 'CNY') return
  const budget = await videoBudget(deps, context, task, input.segmentIndex)
  const row = budget.rows.find((r) => r.index === input.segmentIndex)
  if (
    !row?.video_signature ||
    (input.expectedPriceVersion && row.price_version !== input.expectedPriceVersion)
  )
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '价格已变化，请刷新后确认')
  if (row.pause_reason === 'TASK_BUDGET_EXCEEDED')
    throw new JmError('JM_TASK_BUDGET_EXCEEDED', '任务预算不足')
  if (!budget.account) throw new JmError('JM_BUDGET_ACCOUNT_MISSING', '预算账户未配置')
  if (!row.can_reserve) throw new JmError('JM_BUDGET_EXCEEDED', '可用余额不足')
  return row.video_signature
}
export async function videoBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  index?: number,
) {
  const view = await loadBudgetDetail(deps, context, task)
  if (task.feeCurrency !== 'CNY' || !task.libraryId || !task.modelProfileKey || !deps.models.quoteCost)
    return view
  const row = quoteRow(view.rows, index)
  if (!row || ['reserved', 'review_required'].includes(row.state)) return view
  const input = await plannedInput(deps, context, task, row).catch((e: unknown) => {
    if (e instanceof JmError) return null
    throw e
  })
  if (!input) return view
  const quote = await deps.models.quoteCost(callerOf(context), input, deps.traceId)
  applyQuote(task, row, view.account?.available_amount ?? null, quote)
  return summarize(task, view, row)
}
function summarize(
  task: JmTaskRecord,
  view: Awaited<ReturnType<typeof loadBudgetDetail>>,
  row: JmBudgetRowView,
) {
  const account = view.account ? { availableAmount: view.account.available_amount } : null
  const totals = computeTotals(view.rows, view.reconciliation, task.budget, account, taskBudgetUsed(task))
  Object.assign(view, {
    pricing_status: pricingStatusOf(view.rows),
    estimated_remaining: totals.remaining,
    estimated_remaining_cny: money(totals.remaining),
    estimated_total: totals.estimated,
    estimated_total_cny: money(totals.estimated),
    shortfall: totals.shortfall,
    shortfall_cny: money(totals.shortfall),
    task_budget_shortfall: totals.taskShortfall,
    task_budget_shortfall_cny: money(totals.taskShortfall),
    account_shortfall: totals.accountShortfall,
    account_shortfall_cny: money(totals.accountShortfall),
    paused: !!row.pause_reason,
    pause_reason: row.pause_reason,
    pause_message: row.pause_reason ? PAUSE_MESSAGES[row.pause_reason] : null,
  })
  return view
}
function quoteRow(rows: JmBudgetRowView[], index?: number) {
  return index === undefined
    ? (rows.find((r) => !['settled', 'imported'].includes(r.state)) ?? rows.at(-1))
    : rows.find((r) => r.index === index)
}

function setQuote(
  task: JmTaskRecord,
  row: JmBudgetRowView,
  available: number | null,
  quote: ModelQuote,
  amount: number | null,
) {
  const reason = decision(task, available, amount)
  const pending = row.state !== 'settled' && row.state !== 'imported'
  Object.assign(row, {
    price_source: quote.priceSource ?? 'provider',
    price_version: quote.priceVersion,
    video_signature: quoteDigest(row.quote_signature, quote),
    estimated_amount: amount,
    estimated_amount_cny: money(amount),
    pricing_status: amount === null ? 'unverified' : 'configured',
    pause_reason: reason,
    can_reserve: !reason,
    remaining_estimate_amount: pending ? amount : 0,
    remaining_estimate_amount_cny: money(pending ? amount : 0),
    basis:
      amount === null
        ? '费用未知，可能超出预算，按原单核对实扣'
        : quote.priceSource === 'admin'
          ? '管理员估价，按实际账单结算'
          : '渠道报价，按实际账单结算',
  })
}
