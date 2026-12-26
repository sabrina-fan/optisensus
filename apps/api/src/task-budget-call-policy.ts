import type { BusinessModels } from '@optisensus/database'
import type { TaskScope } from './task-records.js'
import type { BudgetReservationRecord, PricingRuleRecord } from './budget-records.js'
import { findActivePricingRule } from './budget-access.js'
import { TaskError } from './task-policy.js'

export interface ReserveInput {
  readonly attemptId?: string
  readonly modelKeyDigest?: string
  readonly scope: TaskScope
  readonly userId: string
  readonly taskId: string
  readonly request: { readonly taskKind: string; readonly operation: string }
  readonly model?: string | null
  readonly expectedRuleId?: string | null
  readonly now: Date
}

export function reservationBase(scope: TaskScope, userId: string, rule: PricingRuleRecord, taskId: string) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
    workbench: scope.workbench,
    userId,
    model: rule.model,
    taskId,
    pricingRuleId: rule.id,
  }
}

export async function confirmedRule(client: BusinessModels, input: ReserveInput): Promise<PricingRuleRecord> {
  const rule =
    input.model === null
      ? null
      : await findActivePricingRule(
          client,
          input.scope,
          input.request.taskKind,
          input.request.operation,
          input.model,
        )
  if (input.expectedRuleId !== undefined && input.expectedRuleId !== rule?.id) {
    throw new TaskError('PRICING_RULE_CHANGED', '确认的定价规则已变化')
  }
  if (rule === null || rule.terms.length === 0) {
    throw new TaskError('PRICING_RULE_MISSING', '任务定价或结算规则未配置')
  }
  return rule
}

export type ModelReceipt = {
  modelInvocationId: string
  modelRequestDigest?: string
  executionId: string | null
  usageId: string | null
  now: Date
}

// 未返回的字段可以由后续查单补齐，已有值不可替换。
function conflicts(stored: unknown, incoming: string | null | undefined) {
  return stored != null && incoming != null && stored !== incoming
}

export function receiptMetadata(row: BudgetReservationRecord, input: ModelReceipt) {
  if (
    conflicts(row.metadata?.modelRequestDigest, input.modelRequestDigest) ||
    conflicts(row.metadata?.modelInvocationId, input.modelInvocationId) ||
    conflicts(row.executionId, input.executionId) ||
    conflicts(row.usageId, input.usageId)
  ) {
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '模型受理凭据冲突')
  }
  return {
    ...row.metadata,
    modelInvocationId: input.modelInvocationId,
    ...(input.modelRequestDigest && { modelRequestDigest: input.modelRequestDigest }),
  }
}
