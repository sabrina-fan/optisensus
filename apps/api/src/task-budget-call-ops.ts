import type { ConnectedBusinessClient } from '@optisensus/database'
import {
  budgetMode,
  lockedBudget,
  listReservationsInScope,
  hasBudgetAccounts,
  releaseBudgetInScope,
  reserveBudget,
  type ReserveInput,
  type ReservationScope,
} from './budget-lifecycle.ts'
import {
  bindReservationReferences,
  bindModelReceipt,
  otherModelOwner,
  bindModelRequest,
  type ModelBinding,
  bindSpeechOrder,
  claimSpeechUsage,
  type SpeechOrder,
  listReservationsByReference,
  markBudgetReview,
} from './budget-reservation-refs.ts'
import { hasRuleAccounts, requirePayableRule } from './budget-access.js'
import type { BudgetMode, BudgetWorkspace } from './budget-policy.js'
import type { BudgetReservationRecord, PricingRuleRecord } from './budget-records.ts'
import { confirmedRule } from './task-budget-call-policy.js'
import { TaskError } from './task-policy.js'

type ReferenceInput = {
  readonly modelInvocationId?: string
  readonly modelRequestDigest?: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly now: Date
}

export type TaskCallBudgetStore = {
  otherModelOwner(namespace: string, key: string, taskId: string): Promise<boolean>
  bindModelRequest(taskId: string, scope: ReservationScope, input: ModelBinding): Promise<boolean>
  quoteBudgetMode(scope: BudgetWorkspace, userId: string, rule: PricingRuleRecord | null): Promise<BudgetMode>
  bindSpeechOrder(input: SpeechOrder): Promise<BudgetReservationRecord[]>
  claimSpeechUsage(scope: SpeechOrder['scope'], taskId: string, usageId: string): Promise<boolean>
  reserveCallBudget(
    input: Omit<ReserveInput, 'model'> & { resolveModel: () => Promise<string> },
  ): Promise<BudgetReservationRecord[]>
  releaseTaskBudgetInScope(
    taskId: string,
    scope: ReservationScope,
    reason: string,
    now: Date,
    attemptId?: string,
  ): Promise<BudgetReservationRecord[]>
  bindReservationReferences(
    taskId: string,
    scope: ReservationScope,
    input: ReferenceInput,
  ): Promise<BudgetReservationRecord[]>
  markBudgetReview(
    taskId: string,
    scope: ReservationScope,
    reason: string,
    input: ReferenceInput,
  ): Promise<void>
  listReservationsByReference(
    reference: { readonly usageId?: string; readonly executionId?: string },
    scope: ReservationScope,
  ): Promise<BudgetReservationRecord[]>
}

// 本地仅判断是否存在可支付的价目。即使只剩一种，也不能据此推断档案的模型。
async function preflightCallBudget(client: ConnectedBusinessClient, input: ReserveInput): Promise<boolean> {
  const { scope, userId, taskId, request } = input
  const existing = await listReservationsInScope(client, taskId, scope)
  if (existing.length > 0) {
    if (existing.some((r) => r.userId !== userId))
      throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '预留幂等键作用域不一致')
    // 重放沿用原预留，不再要求一份可用余额。
    return true
  }
  if (!(await hasBudgetAccounts(client, scope))) return false
  await requirePayableRule(client, scope, userId, request)
  return true
}

async function reserveCallBudget(
  client: ConnectedBusinessClient,
  { resolveModel, ...input }: Parameters<TaskCallBudgetStore['reserveCallBudget']>[0],
) {
  // 授权目录查询在事务外完成，事务内重新核对精确价目和余额。
  const model = (await preflightCallBudget(client, input)) ? await resolveModel() : null
  return lockedBudget(client, input.taskId, async (tx) => {
    const key = input.modelKeyDigest
    if (key) {
      await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${'model:' + key})::bigint)::text)`
      if (await otherModelOwner(tx, input.scope.ownerNamespace, key, input.taskId))
        throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '原键已绑定其他调用')
    }
    const reservations = await reserveBudget(tx, { ...input, model })
    if (
      reservations.some((r) => r.status === 'released' && r.releaseReason?.startsWith('platform_rejected:'))
    ) {
      throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '原预留已因拒绝而释放')
    }
    if (
      reservations.some(
        (entry) =>
          entry.userId !== input.userId ||
          (model !== null && entry.model !== model) ||
          (input.expectedRuleId !== undefined && input.expectedRuleId !== entry.pricingRuleId),
      )
    ) {
      throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '预留幂等键对应用户、模型或价目不一致')
    }
    // 复用已绑定的模型预留可以免查余额，但继续签发前仍须核对当前价目。
    const bound = key && reservations.find((r) => r.status === 'reserved' && r.metadata?.modelRequestDigest)
    if (bound) await confirmedRule(tx, { ...input, model, expectedRuleId: bound.pricingRuleId })
    return reservations
  })
}

export function taskCallBudgetMethods(client: ConnectedBusinessClient): TaskCallBudgetStore {
  return {
    otherModelOwner: (namespace, key, taskId) => otherModelOwner(client, namespace, key, taskId),
    bindModelRequest: (taskId, scope, input) =>
      lockedBudget(client, taskId, (tx) => bindModelRequest(tx, taskId, scope, input)),
    async quoteBudgetMode(scope, userId, rule) {
      const mode = await budgetMode(client, scope)
      if (mode !== 'required' || !rule) return mode
      return (await hasRuleAccounts(client, scope, userId, rule)) ? 'required' : 'missing'
    },
    reserveCallBudget: (input) => reserveCallBudget(client, input),
    releaseTaskBudgetInScope: (taskId, scope, reason, now, attemptId) =>
      lockedBudget(client, taskId, (transaction) =>
        releaseBudgetInScope(transaction, taskId, scope, reason, { now, attemptId }),
      ),
    bindSpeechOrder: (input) =>
      input.submittedTaskId
        ? lockedBudget(client, input.submittedTaskId, (tx) => bindSpeechOrder(tx, input))
        : client.$transaction((tx) => bindSpeechOrder(tx, input)),
    claimSpeechUsage: (scope, taskId, usageId) =>
      client.$transaction((tx) => claimSpeechUsage(tx, scope, taskId, usageId)),
    bindReservationReferences: (taskId, scope, input) =>
      lockedBudget(client, taskId, (transaction) =>
        input.modelInvocationId
          ? bindModelReceipt(transaction, taskId, scope, {
              ...input,
              modelInvocationId: input.modelInvocationId,
            })
          : bindReservationReferences(transaction, taskId, scope, input),
      ),
    markBudgetReview: (taskId, scope, reason, input) =>
      lockedBudget(client, taskId, (transaction) =>
        markBudgetReview(transaction, taskId, scope, reason, input),
      ),
    listReservationsByReference: (reference, scope) => listReservationsByReference(client, reference, scope),
  }
}
