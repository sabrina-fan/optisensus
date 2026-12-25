import { AccessError } from '../access-policy.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import { markSegmentBudgetReview, releaseSegmentBudget, settleSegmentBudget } from './budget-settle.ops.ts'
import { JmError } from './errors.ts'
import type { JmGenerationRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'

const UNCERTAIN_ERROR_CODES = new Set([
  'PLATFORM_UNAVAILABLE',
  'PLATFORM_RESPONSE_INVALID',
  'MODEL_PROVIDER_UNAVAILABLE',
])

export type BudgetAction =
  | {
      kind: 'settle'
      executionId: string
      usageId: string
      measuredFeeMicros: number | null
      providerRequestId?: string
    }
  | { kind: 'release'; releaseKind: 'released' | 'cancelled'; reason: string }
  | { kind: 'review'; reason: string; providerRequestId?: string }

export function errorInfo(error: unknown): { code: string; message: string } {
  if (error instanceof JmError) {
    return { code: error.code, message: error.message.length > 0 ? error.message : error.code }
  }
  if (error instanceof AccessError) {
    return { code: error.code, message: error.message.length > 0 ? error.message : error.code }
  }
  if (error instanceof Error) {
    return { code: 'MODEL_GATEWAY_ERROR', message: error.message.length > 0 ? error.message : '模型调用失败' }
  }
  return { code: 'MODEL_GATEWAY_ERROR', message: '模型调用失败' }
}

export function isUncertainError(error: unknown): error is AccessError {
  return error instanceof AccessError && UNCERTAIN_ERROR_CODES.has(error.code)
}

export async function runBudgetAction(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
  action: BudgetAction | null,
): Promise<void> {
  if (!action) return
  if (action.kind === 'settle') {
    await settleSegmentBudget(deps, context, taskId, record.budgetRequestKey, {
      executionId: action.executionId,
      usageId: action.usageId,
      measuredFeeMicros: action.measuredFeeMicros,
      ...(action.providerRequestId === undefined ? {} : { providerRequestId: action.providerRequestId }),
    })
    return
  }
  if (action.kind === 'release') {
    await releaseSegmentBudget(deps, context, taskId, record.budgetRequestKey, {
      reason: action.reason,
      kind: action.releaseKind,
      confirmedNotCharged: true,
    })
    return
  }
  await markSegmentBudgetReview(deps, context, taskId, record.budgetRequestKey, {
    reason: action.reason,
    ...(action.providerRequestId === undefined ? {} : { providerRequestId: action.providerRequestId }),
  })
}

export function settleOrRelease(input: {
  invocation: ModelInvocationView
  record: JmGenerationRecord
  releaseKind: 'released' | 'cancelled'
  reason: string
}): BudgetAction {
  const usage = input.invocation.usage
  if (input.invocation.status === 'succeeded' || (usage !== null && usage !== undefined)) {
    const providerRequestId = input.invocation.providerRequestId ?? input.record.providerRequestId
    return {
      kind: 'settle',
      executionId: input.invocation.invocationId || input.record.attemptId,
      usageId: input.record.attemptId,
      measuredFeeMicros: usage?.providerFeeMicros ?? null,
      ...(providerRequestId === null ? {} : { providerRequestId }),
    }
  }
  return { kind: 'release', releaseKind: input.releaseKind, reason: input.reason }
}
