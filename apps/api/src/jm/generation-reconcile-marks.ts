import { releaseBudgetIntent, reviewBudgetIntent } from './budget-receipt.ts'
import { JmError } from './errors.ts'
import { processRecordBudgetIntent } from './generation-budget-intent.ts'
import { markRecordStopped, markRecordUncertain } from './generation-marks.ts'
import type { JmGenerationRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import type { JmTaskRecord } from './types.ts'

async function processReviewIntent(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  attemptId: string,
): Promise<void> {
  try {
    await processRecordBudgetIntent({ deps, context, taskId, attemptId })
  } catch (error) {
    const alreadyReviewed =
      error instanceof JmError &&
      (error.code === 'JM_BUDGET_STATE_INVALID' || error.code === 'JM_BUDGET_REQUEST_NOT_FOUND')
    if (alreadyReviewed) return
    throw error
  }
}

export async function reviewBudget(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  record: JmGenerationRecord
  code: string
  providerRequestId: string | null
}): Promise<void> {
  const { deps, context, taskId, record } = input
  await markRecordUncertain({
    deps,
    context,
    taskId,
    attemptId: record.attemptId,
    code: record.errorCode ?? input.code,
    message: record.errorMessage ?? `供应商结果待核对：${input.code}`,
    providerRequestId: input.providerRequestId,
    budgetIntent: reviewBudgetIntent({
      reason: `uncertain_${input.code}`.slice(0, 256),
      providerRequestId: input.providerRequestId,
    }),
  })
  await processReviewIntent(deps, context, taskId, record.attemptId)
}

type UncertainInput = {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  context: JmProjectContext
  code: string
  message: string
  providerRequestId?: string | null
  invocationId?: string | null
  keepExisting?: boolean
}

function uncertainFields(input: UncertainInput): {
  code: string
  message: string
  providerRequestId: string | null
  invocationId: string | null
} {
  const record = input.record
  const keep = input.keepExisting === true && record.status === 'uncertain' && record.errorCode !== null
  const code = keep ? (record.errorCode ?? input.code) : input.code
  const message = keep ? (record.errorMessage ?? input.message) : input.message
  const providerRequestId =
    input.providerRequestId === undefined ? record.providerRequestId : input.providerRequestId
  const invocationId = input.invocationId === undefined ? record.invocationId : input.invocationId
  return { code, message, providerRequestId, invocationId }
}

export async function markUncertainAndReview(input: UncertainInput): Promise<void> {
  const { deps, task, record, context } = input
  const fields = uncertainFields(input)
  const budgetIntent = reviewBudgetIntent({
    reason: `uncertain_${fields.code}`.slice(0, 256),
    providerRequestId: fields.providerRequestId,
  })
  await markRecordUncertain({
    deps,
    context,
    taskId: task.id,
    attemptId: record.attemptId,
    ...fields,
    budgetIntent,
  })
  await processReviewIntent(deps, context, task.id, record.attemptId)
}

export async function markMismatch(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  context: JmProjectContext
  providerRequestId: string | null
}): Promise<void> {
  await markUncertainAndReview({
    deps: input.deps,
    task: input.task,
    record: input.record,
    context: input.context,
    code: 'MODEL_INVOCATION_MISMATCH',
    message: '供应商调用身份与原始请求不一致，已保留调用号等待核对',
    providerRequestId: input.providerRequestId ?? input.record.providerRequestId,
  })
}

export async function stopUnacceptedSubmission(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  context: JmProjectContext
}): Promise<void> {
  const { deps, task, record, context } = input
  await markRecordStopped({
    deps,
    context,
    taskId: task.id,
    attemptId: record.attemptId,
    code: 'JM_GENERATION_STOPPED',
    message: '任务已停止，供应商未受理本次提交',
    budgetIntent: releaseBudgetIntent('cancelled', 'JM_GENERATION_STOPPED'),
  })
  await processRecordBudgetIntent({ deps, context, taskId: task.id, attemptId: record.attemptId })
}
