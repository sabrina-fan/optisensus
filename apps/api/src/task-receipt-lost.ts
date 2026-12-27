import type { SubmitOutcome } from './mp-003-client.js'
import { canResubmit } from './task-lookup-retry.js'
import { retryDelayMs, type TaskRequest } from './task-policy.js'
import type { TaskRecord } from './task-records.js'
import { updateOutbox, type TaskRuntime } from './task-service-shared.js'

type AmbiguousOutcome = Extract<SubmitOutcome, { kind: 'ambiguous' }>

export type ReceiptLostInput = {
  readonly request: TaskRequest
  readonly outcome: AmbiguousOutcome
  readonly attemptNumber: number
  readonly settledAt: Date
}

type ReceiptLostValues = {
  readonly reasonCode: 'SUBMIT_TIMEOUT' | 'SUBMIT_UNAVAILABLE'
  readonly retryable: boolean
  readonly nextAt: Date
}

function valuesOf(input: ReceiptLostInput): ReceiptLostValues {
  const reasonCode = input.outcome.reason === 'timeout' ? 'SUBMIT_TIMEOUT' : 'SUBMIT_UNAVAILABLE'
  const retryable = canResubmit(input.request.retryPolicy, input.attemptNumber, reasonCode)
  const delay = retryDelayMs(input.request.retryPolicy, input.attemptNumber)
  return { reasonCode, retryable, nextAt: new Date(input.settledAt.getTime() + delay) }
}

function errorJsonOf(values: ReceiptLostValues): Record<string, unknown> {
  return {
    code: values.reasonCode,
    retryable: values.retryable,
    nextLookupAt: values.nextAt.toISOString(),
  }
}

function outboxDataOf(values: ReceiptLostValues): Record<string, unknown> {
  return {
    status: values.retryable ? 'pending' : 'blocked',
    nextAttemptAt: values.retryable ? values.nextAt : null,
    lastErrorCode: values.reasonCode,
  }
}

function eventPayloadOf(task: TaskRecord, input: ReceiptLostInput, values: ReceiptLostValues) {
  return {
    reason: input.outcome.reason,
    attempt: input.attemptNumber,
    idempotencyKey: task.intentKey,
    nextAttemptAt: values.retryable ? values.nextAt.toISOString() : null,
    nextLookupAt: values.nextAt.toISOString(),
  }
}

export async function recordReceiptLost(
  runtime: TaskRuntime,
  task: TaskRecord,
  input: ReceiptLostInput,
): Promise<void> {
  const values = valuesOf(input)
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      { status: 'dispatching', submissionUnknown: true, errorJson: errorJsonOf(values) },
      input.settledAt,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(tx, task.id, 'submit', outboxDataOf(values), input.settledAt)
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.receipt_lost',
      eventPayloadOf(task, input, values),
      input.settledAt,
    )
  })
}
