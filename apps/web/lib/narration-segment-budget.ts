import type { JmTaskBudget, JmTaskBudgetRow } from './narration-budget-types.ts'
import { formatAmount } from './narration-format.ts'

const reasons: Record<string, string> = {
  TASK_BUDGET_EXCEEDED: '本段任务预算不足',
  ACCOUNT_BUDGET_EXCEEDED: '本段平台账户预算不足',
  BUDGET_ACCOUNT_MISSING: '平台预算账户未配置',
  PRICING_RULE_MISSING: '暂无本段报价，请刷新费用估算。',
  MODEL_REQUIRED: '请先选择视频生成模型',
  SEGMENT_ACTIVE: '本段已预留，请勿重复占额',
  REVIEW_REQUIRED: '本段费用待核对',
}

function legacyPause(budget: JmTaskBudget) {
  return budget.paused || (budget.shortfall ?? 0) > 0
}

export function segmentIssue(budget: JmTaskBudget, row: JmTaskBudgetRow): string | null {
  if (row.pause_reason) return reasons[row.pause_reason] ?? '本段暂不可预留，请核对预算与报价。'
  if (row.pricing_status !== 'configured' || row.estimated_amount === null)
    return '暂无本段报价，请刷新费用估算。'
  if (row.can_reserve === false) return '本段不可预留，请核对预算与报价。'
  // 旧服务没有分段许可时，保留原有整单拦截。
  if (row.can_reserve === undefined && legacyPause(budget))
    return budget.pause_message || '预算不足，请核对预算与可用额度。'
  return null
}

export function plannedCredits(budget: JmTaskBudget, index: number) {
  const estimate = budget.credit_plan?.rows.find((row) => row.index === index)?.estimated
  return estimate == null ? '本段积分待估' : '本段预计 ' + formatAmount(estimate) + ' 积分'
}
