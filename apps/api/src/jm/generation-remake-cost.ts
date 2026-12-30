import { displayFee } from './money.js'
import { snakeMoney } from './money-views.js'
import { PAUSE_MESSAGES, taskBudgetUsed } from './budget-estimate.js'
import { videoBudget } from './video-quote.ts'
import { pushBlocker } from './generation-remake-blockers.js'
import type { RemakeBlockerView, RemakeCostView } from './generation-remake-types.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import type { JmTaskRecord } from './types.js'

type BudgetDetail = Awaited<ReturnType<typeof videoBudget>>
type BudgetRow = BudgetDetail['rows'][number]

function budgetFigures(
  task: JmTaskRecord,
  additional: number | null,
): Pick<RemakeCostView, 'committedAmount' | 'remainingBefore' | 'remainingAfter' | 'shortfall'> {
  const committedAmount = taskBudgetUsed(task)
  const remainingBefore = task.budget - committedAmount
  if (additional === null) {
    return { committedAmount, remainingBefore, remainingAfter: null, shortfall: 0 }
  }
  return {
    committedAmount,
    remainingBefore,
    remainingAfter: remainingBefore - additional,
    shortfall: Math.max(0, committedAmount + additional - task.budget),
  }
}

function accountFigures(
  additional: number | null,
  available: number | null,
): Pick<RemakeCostView, 'accountAvailableBefore' | 'accountAvailableAfter' | 'accountShortfall'> {
  if (additional === null) {
    return { accountAvailableBefore: available, accountAvailableAfter: null, accountShortfall: 0 }
  }
  if (available === null) {
    return { accountAvailableBefore: null, accountAvailableAfter: null, accountShortfall: additional }
  }
  return {
    accountAvailableBefore: available,
    accountAvailableAfter: available - additional,
    accountShortfall: Math.max(0, additional - available),
  }
}

function costOf(task: JmTaskRecord, row: BudgetRow | null, budget: BudgetDetail): RemakeCostView {
  const additional = row === null ? null : row.estimated_amount
  const available = budget.account === null ? null : budget.account.available_amount
  return {
    unit: budget.unit,
    additionalEstimatedAmount: additional,
    pricingStatus: row === null ? 'unverified' : row.pricing_status,
    pricingRuleId: row === null ? null : row.pricing_rule_id,
    pricingRuleVersion: row === null ? null : row.pricing_rule_version,
    ratePerSecond: row === null ? null : row.rate_per_second,
    taskBudget: task.budget,
    ...budgetFigures(task, additional),
    ...accountFigures(additional, available),
  }
}

function pushBudgetBlockers(
  blockers: RemakeBlockerView[],
  cost: RemakeCostView,
  accountExists: boolean,
  task: JmTaskRecord,
): void {
  if (cost.pricingStatus !== 'configured' || cost.additionalEstimatedAmount === null) {
    pushBlocker(blockers, 'JM_PRICING_RULE_MISSING', '尚未配置平台 API 价目规则，已暂停下一次付费提交')
    return
  }
  const additional = cost.additionalEstimatedAmount
  if (cost.shortfall > 0) {
    pushBlocker(
      blockers,
      'JM_TASK_BUDGET_EXCEEDED',
      `任务预算不足（差额 ${displayFee(task, cost.shortfall)}），已暂停下一次付费提交`,
    )
  }
  if (!accountExists) {
    pushBlocker(blockers, 'JM_BUDGET_ACCOUNT_MISSING', '当前用户尚未配置平台预算账户，已暂停下一次付费提交')
    return
  }
  const available = cost.accountAvailableBefore === null ? 0 : cost.accountAvailableBefore
  if (additional > available) {
    pushBlocker(blockers, 'JM_BUDGET_EXCEEDED', '平台账户可用额度不足，已暂停下一次付费提交')
  }
}

export async function resolveRemakeCost(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: { segmentIndex: number; modelId: string | null; blockers: RemakeBlockerView[] },
): Promise<{ cost: RemakeCostView; quoteSignature: string | null }> {
  const budget = await videoBudget(deps, context, task, input.segmentIndex)
  const row = budget.rows.find((entry) => entry.index === input.segmentIndex) ?? null
  const cost = costOf(task, row, budget)
  checkCost(row, cost, budget, task, input)
  if (task.feeCurrency === 'CNY') {
    // 旧微元差额为必填数字。未知估价时，人民币差额与剩余额度一起保留待核。
    const amounts =
      cost.additionalEstimatedAmount === null ? { ...cost, shortfall: null, accountShortfall: null } : cost
    Object.assign(
      cost,
      snakeMoney(amounts, [
        'additionalEstimatedAmount',
        'ratePerSecond',
        'taskBudget',
        'committedAmount',
        'remainingBefore',
        'remainingAfter',
        'shortfall',
        'accountAvailableBefore',
        'accountAvailableAfter',
        'accountShortfall',
      ]),
    )
  }
  return { cost, quoteSignature: row?.video_signature ?? row?.quote_signature ?? null }
}

function checkCost(
  row: BudgetRow | null,
  cost: RemakeCostView,
  budget: BudgetDetail,
  task: JmTaskRecord,
  input: { blockers: RemakeBlockerView[] },
) {
  const reason = row?.pause_reason
  const active = reason === 'SEGMENT_ACTIVE' || reason === 'REVIEW_REQUIRED'
  const signature = row?.video_signature
  if (signature && row.price_source === 'unknown') checkUnpriced(row, cost, input.blockers)
  else if (!budget.meter_only) pushBudgetBlockers(input.blockers, cost, budget.account !== null, task)
  else if (!signature && !active)
    pushBlocker(
      input.blockers,
      'JM_BUDGET_REQUEST_CONFLICT',
      '无法确认本次报价，请核对分段和模型配置后重新预览',
    )
  if (active) {
    pushBlocker(input.blockers, 'JM_SEGMENT_BUDGET_ACTIVE', PAUSE_MESSAGES[reason])
  }
}
function checkUnpriced(row: BudgetRow, cost: RemakeCostView, blockers: RemakeBlockerView[]) {
  Object.assign(cost, { price_source: 'unknown' })
  const reason = row.pause_reason
  if (!reason) return
  const code =
    reason === 'BUDGET_ACCOUNT_MISSING'
      ? 'JM_BUDGET_ACCOUNT_MISSING'
      : reason === 'TASK_BUDGET_EXCEEDED'
        ? 'JM_TASK_BUDGET_EXCEEDED'
        : 'JM_BUDGET_EXCEEDED'
  pushBlocker(blockers, code, PAUSE_MESSAGES[reason])
}
