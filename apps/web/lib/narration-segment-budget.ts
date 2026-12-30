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

export function preflightIssue(row: JmTaskBudgetRow) {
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

function legacyPause(budget: JmTaskBudget) {
  return budget.paused || (budget.shortfall ?? 0) > 0
}

export function segmentIssue(budget: JmTaskBudget, row: JmTaskBudgetRow): string | null {
  if (row.pause_reason)
    return preflightIssue(row) ?? reasons[row.pause_reason] ?? '本段暂不可预留，请核对预算与报价。'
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
