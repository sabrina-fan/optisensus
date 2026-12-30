import { TaskError } from './task-policy.js'
import { newBudgetAccountData } from './budget-account-policy.js'
import { sha256Hex } from './mp-003-contract.js'
import { toAccount } from './budget-records.js'
import { FEE_UNIT } from './budget-cny.js'
import { modelMeterOnly } from './budget-policy.js'
import type { PricingRuleRecord } from './budget-records.js'
import type { ReserveInput } from './budget-policy.js'

export const METER_RULE = 'meter-only'

export function metered(input: ReserveInput) {
  if (!modelMeterOnly(input.scope.workbench)) return false
  const { taskKind, operation } = input.request
  if (taskKind === 'model_invocation') return operation !== 'text.generate'
  return ['book_free', 'speech', 'node_frame', 'clip_frame', 'clip_sample'].includes(taskKind)
}

export function meterRule(input: ReserveInput, rule: PricingRuleRecord | null): PricingRuleRecord {
  const { workspaceId, ownerNamespace, workbench } = input.scope
  const model = rule?.model ?? input.model ?? 'frame-model-v1'
  const id = rule?.id ?? METER_RULE
  if (input.expectedRuleId !== undefined && input.expectedRuleId !== id)
    throw new TaskError('PRICING_RULE_CHANGED', '确认的定价规则已变化')
  return {
    workspaceId,
    ownerNamespace,
    workbench,
    model,
    id,
    taskKind: input.request.taskKind,
    operation: input.request.operation,
    active: true,
    version: rule?.version ?? 0,
    createdAt: input.now,
    terms: [
      {
        id,
        ruleId: id,
        unit: FEE_UNIT,
        feeCurrency: 'CNY',
        estimateAmount: 0,
        multiplierNumerator: 1,
        multiplierDenominator: 1,
      },
    ],
  }
}

export function meterIdentity(input: ReserveInput, model: string) {
  const { workspaceId, ownerNamespace, workbench } = input.scope
  const key = { workspaceId, ownerNamespace, workbench, userId: input.userId, model, unit: FEE_UNIT } as const
  const id = 'meter_' + sha256Hex(JSON.stringify(key))
  return {
    id,
    key,
    account: newBudgetAccountData({ ...key, feeCurrency: 'CNY', now: input.now, limitAmount: 0 }, id),
  }
}
export function meterBalance(row: Record<string, unknown> | null, id: string, create: boolean) {
  if (!row) {
    if (create) throw new TaskError('BUDGET_CONFLICT', '计量账户不存在')
    return { id, available: null }
  }
  const account = toAccount(row)
  if (account.feeCurrency !== 'CNY') throw new TaskError('BUDGET_CONFLICT', '请先核实历史账户币种')
  if (account.id === id && account.limitAmount === 0) return { id, available: null }
  return {
    id: account.id,
    available:
      account.limitAmount - account.reservedAmount - (account.settledAmount - account.reversedAmount),
  }
}
