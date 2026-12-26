import { retryDelayMs, taskRequestOf } from './task-policy.js'
import type { TaskRecord } from './task-records.js'
import { isRecord, updateOutbox, type TaskRuntime } from './task-service-shared.js'

type LookupFailureCode = 'LOOKUP_NOT_FOUND' | 'LOOKUP_UNAVAILABLE'
type LookupFailureVia = 'key' | 'execution'

export type LookupFailureInput = {
  readonly runtime: TaskRuntime
  readonly task: TaskRecord
  readonly now: Date
  readonly code: LookupFailureCode
  readonly reason: string
  readonly via: LookupFailureVia
}

type PreviousFailure = {
  readonly attempts: number
  readonly retryable: boolean
  readonly code: string | null
}

function previousFailureOf(task: TaskRecord): PreviousFailure | null {
  if (!isRecord(task.errorJson)) return null
  const attempts = task.errorJson.lookupAttempts
  if (typeof attempts !== 'number' || !Number.isSafeInteger(attempts) || attempts < 0) return null
  return {
    attempts,
    retryable: task.errorJson.retryable === true,
    code: typeof task.errorJson.code === 'string' ? task.errorJson.code : null,
  }
}

export function lookupRetryPending(task: TaskRecord, now: Date): boolean {
  if (!isRecord(task.errorJson) || task.errorJson.retryable !== true) return false
  const nextLookupAt = task.errorJson.nextLookupAt
  if (typeof nextLookupAt !== 'string') return false
  const nextAt = Date.parse(nextLookupAt)
  return Number.isFinite(nextAt) && nextAt > now.getTime()
}

function shouldEmitFailure(previous: PreviousFailure | null, retryable: boolean, code: string): boolean {
  if (previous === null) return true
  return previous.retryable !== retryable || (previous.code !== null && previous.code !== code)
}

type LookupFailurePlan = {
  readonly attempts: number
  readonly maxAttempts: number
  readonly retryable: boolean
  readonly nextAt: Date | null
  readonly errorJson: Record<string, unknown>
  readonly emit: boolean
}

function planLookupFailure(task: TaskRecord, input: LookupFailureInput, now: Date): LookupFailurePlan {
  const request = taskRequestOf(task.requestJson)
  const previous = previousFailureOf(task)
  const maxAttempts = Math.max(1, request.retryPolicy.maxAttempts)
  const attempts = Math.min(maxAttempts, (previous?.attempts ?? 0) + 1)
  const retryable = attempts < maxAttempts
  const delay = retryDelayMs(request.retryPolicy, attempts)
  const nextAt = retryable ? new Date(now.getTime() + delay) : null
  const errorJson = {
    code: input.code,
    retryable,
    lookupAttempts: attempts,
    maxLookupAttempts: maxAttempts,
    lookupVia: input.via,
    ...(nextAt === null ? {} : { nextLookupAt: nextAt.toISOString() }),
  }
  return {
    attempts,
    maxAttempts,
    retryable,
    nextAt,
    errorJson,
    emit: shouldEmitFailure(previous, retryable, input.code),
  }
}

function reviewEventPayload(
  task: TaskRecord,
  input: LookupFailureInput,
  plan: LookupFailurePlan,
): Record<string, unknown> {
  return {
    reason: input.reason,
    idempotencyKey: task.intentKey,
    autoResubmit: false,
    retryable: plan.retryable,
    attempt: plan.attempts,
    maxAttempts: plan.maxAttempts,
    ...(input.via === 'execution' ? { executionId: task.executionId } : {}),
    ...(plan.nextAt === null ? {} : { nextAttemptAt: plan.nextAt.toISOString() }),
  }
}

export async function recordLookupFailure(input: LookupFailureInput): Promise<void> {
  const { runtime, task, now } = input
  const plan = planLookupFailure(task, input, now)
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'awaiting_verification',
        submissionUnknown: input.via === 'key' ? true : task.submissionUnknown,
        errorJson: plan.errorJson,
      },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    if (input.via === 'key') {
      await updateOutbox(
        tx,
        task.id,
        'submit',
        {
          status: plan.retryable ? 'pending' : 'blocked',
          nextAttemptAt: plan.nextAt,
          lastErrorCode: input.code,
        },
        now,
      )
    }
    if (!plan.emit) return
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.review_required',
      reviewEventPayload(task, input, plan),
      now,
    )
  })
}
