'use client'
import type {
  JmTaskBudget as Budget,
  JmTaskBudgetRow as Row,
  JmTaskBudgetRequest as Request,
} from '../../../../../../lib/narration-budget-types.ts'
import { yuan } from '../../../../../../lib/jm-cny.ts'
import { preflightIssue, segmentIssue } from '../../../../../../lib/narration-segment-budget.ts'
import styles from './narration.module.css'

function pendingIssue(row: Row) {
  if (row.state === 'reserved') return '本段已预留，请勿重复占额'
  if (row.cost_state === 'conflict') return '费用冲突，暂停提交'
  if (
    row.state === 'review_required' ||
    row.cost_state === 'pending' ||
    (row.cost_state === 'confirmed' && !row.charged_cny)
  )
    return '费用待对账，暂停提交'
  if (row.state === 'settled' && row.can_reserve !== true) return '本段已结算'
  return null
}

function balanceIssue(budget: Budget) {
  if (!budget.account || budget.account.available_amount <= 0) return '账户未配置或余额不足'
  const amount = budget.available_amount_cny?.amount
  if (!amount || amount.startsWith('-') || amount === '0.000000') return '任务余额不足'
  return null
}

function unknownIssue(budget: Budget, row: Row) {
  const allowed = row.can_reserve && !row.pause_reason
  if (budget.meter_only && allowed) return null
  return balanceIssue(budget) ?? (allowed ? null : '本段暂不可提交')
}

export function cnyIssue(budget: Budget, row: Row) {
  const issue = pendingIssue(row) ?? preflightIssue(row)
  if (issue) return issue
  if (!budget.task_budget_cny || !budget.available_amount_cny) return '人民币预算或报价待核对'
  if (row.can_reserve === undefined) return '本段准入待核对'
  if (row.price_source === 'unknown') return unknownIssue(budget, row)
  if (!row.estimated_amount_cny) return '人民币预算或报价待核对'
  return segmentIssue(budget, row)
}

function stateText(item: Row | Request) {
  if (item.cost_state === 'conflict') return '费用冲突'
  if (item.charged_cny) return '供应商已确认'
  return item.cost_state || item.calculated_cny ? '待对账' : '实扣未知'
}

export function SegmentCosts({ item }: { item: Row | Request }) {
  return (
    <span className={styles.budgetAmounts}>
      {item.price_source === 'unknown' ? (
        <span>费用未知，可能超出预算。按原单核对实际账单。</span>
      ) : (
        <>
          <span>
            {item.price_source === 'admin'
              ? '管理员估价'
              : item.price_source === 'provider'
                ? '渠道报价 · 预计'
                : '预计'}{' '}
            {yuan(item.estimated_amount_cny)}
          </span>
          <span>预留 {yuan(item.reserved_amount_cny)}</span>
        </>
      )}
      <span>计算费用 {yuan(item.calculated_cny)}</span>
      <span>供应商实扣 {item.charged_cny ? yuan(item.charged_cny) : '未知'}</span>
      <span>{stateText(item)}</span>
      {'index' in item ? (
        <span>账本净额 {yuan(item.actual_spent_amount_cny)}</span>
      ) : (
        <span>账本结算 {yuan(item.settled_amount_cny)}</span>
      )}
      {item.reversed_amount > 0 && <span>退款冲正 {yuan(item.reversed_amount_cny)}</span>}
      {item.price_version != null && <span>价格版本 {item.price_version}</span>}
    </span>
  )
}

export function CnyTotals({ budget: b }: { budget: Budget }) {
  return (
    <div className={styles.budgetTotals}>
      <span>任务预算 {yuan(b.task_budget_cny)}</span>
      <span data-testid="narration-task-available">任务可用 {yuan(b.available_amount_cny)}</span>
      <span data-testid="narration-budget-estimated-total">预估总计 {yuan(b.estimated_total_cny)}</span>
      <span data-testid="narration-budget-estimated-remaining">
        待支出预估 {yuan(b.estimated_remaining_cny)}
      </span>
      <span data-testid="narration-budget-reserved-total">已预留 {yuan(b.reserved_total_cny)}</span>
      <span data-testid="narration-budget-actual-total">账本净额 {yuan(b.actual_spent_total_cny)}</span>
      <span data-testid="narration-budget-shortfall">差额 {yuan(b.shortfall_cny)}</span>
      <span>账户可用 {b.account ? yuan(b.account.available_amount_cny) : '未配置'}</span>
      <span data-testid="narration-budget-reconcile">
        {b.reconciliation.balanced ? '内部账本已对账' : '内部账本存在差异'}（{b.reconciliation.entry_count}{' '}
        条分录）
      </span>
    </div>
  )
}

export function hasPending(budget: Budget | null) {
  return (
    budget?.rows.some(
      (row) =>
        row.state === 'review_required' || row.cost_state === 'pending' || row.cost_state === 'conflict',
    ) || pendingRequests(budget)
  )
}
function pendingRequests(budget: Budget | null) {
  return (
    budget?.requests.some(
      (request) =>
        request.status === 'review_required' ||
        request.cost_state === 'pending' ||
        request.cost_state === 'conflict',
    ) ?? false
  )
}
