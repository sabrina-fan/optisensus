import { JmError } from './errors.js'
import { runBudgetAction } from './generation-budget.js'
import { markRecordStopped, markRecordUncertain } from './generation-marks.js'
import type { JmGenerationRecord } from './generation-types.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import type { JmTaskRecord } from './types.js'

export async function reviewBudget(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  record: JmGenerationRecord
  code: string
  providerRequestId: string | null
}): Promise<void> {
  try {
    await runBudgetAction(input.deps, input.context, input.taskId, input.record, {
      kind: 'review',
      reason: `uncertain_${input.code}`.slice(0, 256),
      ...(input.providerRequestId === null ? {} : { providerRequestId: input.providerRequestId }),
    })
  } catch (error) {
    const alreadyReviewed =
      error instanceof JmError &&
      (error.code === 'JM_BUDGET_STATE_INVALID' || error.code === 'JM_BUDGET_REQUEST_NOT_FOUND')
    if (alreadyReviewed) return
    throw error
  }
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
  await markRecordUncertain({
    deps,
    context,
    taskId: task.id,
    attemptId: record.attemptId,
    ...fields,
  })
  await reviewBudget({
    deps,
    context,
    taskId: task.id,
    record,
    code: fields.code,
    providerRequestId: fields.providerRequestId,
  })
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
  })
  await runBudgetAction(deps, context, task.id, record, {
    kind: 'release',
    releaseKind: 'cancelled',
    reason: 'JM_GENERATION_STOPPED',
  })
}
