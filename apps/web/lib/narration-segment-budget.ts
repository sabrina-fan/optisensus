import type { JmTaskBudget, JmTaskBudgetRow } from './narration-budget-types.ts'
import { formatAmount } from './narration-format.ts'

const videoPreflight = new Map([
  ['MODEL_REQUIRED', '请先选择视频生成模型并保存任务。'],
  ['MATERIAL_REQUIRED', '请先套用包含人物和音色的授权素材库。'],
  ['MATERIAL_UNAVAILABLE', '素材不可用，请重新套用授权素材库。'],
  ['AUTHORIZATION_REVOKED', '模型授权已撤销，请重新授权或选择其他模型。'],
  ['AUTHORIZATION_EXPIRED', '授权已过期，请更新授权后刷新模型与预算。'],
  ['AUTHORIZATION_DENIED', '素材授权不允许当前用途，请更换授权素材。'],
  ['MODEL_DISABLED', '模型已停用，请选择其他可用模型。'],
  ['MODEL_UNAVAILABLE', '模型不可用，请刷新模型与预算后重新选择。'],
  ['MODEL_CONFIG_CHANGED', '模型配置已更新，请重新保存任务。'],
  ['MODEL_PARAMETERS_INVALID', '模型参数无效，请检查参数并重新保存任务。'],
  ['GENERATION_NOT_READY', '生成条件未满足，请检查分段及参考素材。'],
  ['QUOTE_PENDING', '轮到本段时按实际生成参数核价并确认费用。'],
  ['QUOTE_UNAVAILABLE', '报价服务未配置，请联系管理员检查视频渠道配置。'],
])

function preflightIssue(row: JmTaskBudgetRow) {
  return row.pause_reason && videoPreflight.get(row.pause_reason)
}

const reasons: Record<string, string> = {
  TASK_BUDGET_EXCEEDED: '本段任务预算不足',
  ACCOUNT_BUDGET_EXCEEDED: '本段平台账户预算不足',
  BUDGET_ACCOUNT_MISSING: '平台预算账户未配置',
  PRICING_RULE_MISSING: '暂无本段报价，请刷新费用估算。',
  SEGMENT_ACTIVE: '本段已预留，请勿重复占额',
  REVIEW_REQUIRED: '本段费用待核对',
}

function pendingIssue(row: JmTaskBudgetRow) {
  if (row.state === 'reserved') return '本段已预留，请勿重复占额'
  if (row.cost_state === 'conflict') return '费用冲突，暂停提交'
  if (
    row.state === 'review_required' ||
    row.cost_state === 'pending' ||
    (row.cost_state === 'confirmed' && !row.charged_cny)
  )
    return '费用待对账，暂停提交'
  return null
}

function balanceIssue(budget: JmTaskBudget) {
  if (!budget.account || budget.account.available_amount <= 0) return '账户未配置或余额不足'
  const amount = budget.available_amount_cny?.amount
  if (!amount || amount.startsWith('-') || amount === '0.000000') return '任务余额不足'
  return null
}

function unknownIssue(budget: JmTaskBudget, row: JmTaskBudgetRow) {
  const allowed = row.can_reserve && !row.pause_reason
  if (budget.meter_only && allowed) return null
  return balanceIssue(budget) ?? (allowed ? null : '本段暂不可提交')
}

function budgetGateIssue(budget: JmTaskBudget, row: JmTaskBudgetRow) {
  if (!budget.task_budget_cny || !budget.available_amount_cny) return '人民币预算或报价待核对'
  if (row.can_reserve === undefined) return '本段准入待核对'
  if (row.state === 'settled' && !row.can_reserve && !row.pause_reason) return '本段已结算'
  return null
}

function earlyIssue(budget: JmTaskBudget, row: JmTaskBudgetRow) {
  const issue = pendingIssue(row) ?? preflightIssue(row)
  if (issue) return issue
  return budgetGateIssue(budget, row)
}

export function segmentIssue(budget: JmTaskBudget, row: JmTaskBudgetRow) {
  const issue = earlyIssue(budget, row)
  if (issue) return issue
  if (row.price_source === 'unknown') return unknownIssue(budget, row)
  if (!row.estimated_amount_cny) return '人民币预算或报价待核对'
  return configuredIssue(row)
}

function configuredIssue(row: JmTaskBudgetRow) {
  if (row.pause_reason) return reasons[row.pause_reason] ?? '本段暂不可预留，请核对预算与报价。'
  if (row.pricing_status !== 'configured' || row.estimated_amount === null)
    return '暂无本段报价，请刷新费用估算。'
  if (row.can_reserve === false) return '本段不可预留，请核对预算与报价。'
  return null
}

export function plannedCredits(budget: JmTaskBudget, index: number) {
  const estimate = budget.credit_plan?.rows.find((row) => row.index === index)?.estimated
  return estimate == null ? '本段积分待估' : '本段预计 ' + formatAmount(estimate) + ' 积分'
}
