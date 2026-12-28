import type { JmBudgetLedgerTx } from '../jm-budget-ledger-types.ts'
import type { JmBudgetRequestRecord, JmTaskRecord } from './types.ts'
import { JmError } from './errors.ts'
import type { TrustedSettleInput } from './budget-types.ts'
export async function saveJournal(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  req: JmBudgetRequestRecord,
  now: Date,
) {
  return {
    task: await tx.saveUnheld(task, { ...req, updatedAt: now.toISOString() }, now),
    requestId: req.idempotencyKey,
    replayed: false,
  }
}
export async function settleVideo(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  req: JmBudgetRequestRecord,
  input: TrustedSettleInput,
  now: Date,
) {
  if (!input.cost || input.measuredFeeMicros === null)
    throw new JmError('JM_BUDGET_STATE_INVALID', '未确认实扣')
  const reversedAmount = input.cost.refunded ?? 0
  if (req.status === 'settled') {
    if (req.settledAmount !== input.measuredFeeMicros)
      throw new JmError('JM_BUDGET_STATE_INVALID', '原单实扣不一致')
    if (reversedAmount <= req.reversedAmount) return { task, requestId: req.idempotencyKey, replayed: true }
  }
  const order: JmBudgetRequestRecord = {
    ...req,
    status: 'settled',
    reviewReason: null,
    executionId: input.executionId,
    usageId: input.usageId,
    providerRequestId: input.executionId,
    settledAt: req.settledAt ?? now.toISOString(),
    settledAmount: input.measuredFeeMicros,
    measuredQuantity: input.measuredFeeMicros,
    reversedAmount,
    cost: input.cost,
    reservedAmount: 0,
  }
  if (req.unheldAccountId) return saveJournal(tx, task, order, now)
  await tx.postVideo(task, order, req, now)
  return { task: await tx.hydrateTask(task), requestId: req.idempotencyKey, replayed: false }
}

export function videoAccountKey(task: JmTaskRecord, order: JmBudgetRequestRecord) {
  const actor = task.generationState?.records.find((r) => r.budgetRequestKey === order.idempotencyKey)?.origin
  if (!actor || actor.projectId !== task.projectId || actor.ownerNamespace !== task.ownerNamespace)
    throw new JmError('JM_BUDGET_STATE_INVALID', '无法确认原单归属')
  return {
    workspaceId: task.workspaceId,
    ownerNamespace: task.ownerNamespace,
    workbench: task.workbench,
    userId: actor.actorId,
    model: order.modelId,
    unit: order.unit,
    feeCurrency: 'CNY',
  }
}
