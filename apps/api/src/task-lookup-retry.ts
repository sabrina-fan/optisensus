import { retryDelayMs, taskRequestOf, type TaskRetryPolicy } from './task-policy.js'
import type { TaskRecord } from './task-records.js'
import { isRecord, updateOutbox, type TaskRuntime } from './task-service-shared.js'

type LookupFailureCode = 'LOOKUP_NOT_FOUND' | 'LOOKUP_UNAVAILABLE'
type LookupFailureVia = 'key' | 'execution'

const DEFERRED_LOOKUP_INITIAL_DELAY_MS = 1_000
const DEFERRED_LOOKUP_MAX_DELAY_MS = 30_000
const DEFERRED_LOOKUP_LOW_FREQUENCY_AFTER = 5

export function deferredLookupDelayMs(attempts: number): number {
  const attempt = Number.isSafeInteger(attempts) && attempts > 0 ? attempts : 1
  if (attempt >= DEFERRED_LOOKUP_LOW_FREQUENCY_AFTER) return DEFERRED_LOOKUP_MAX_DELAY_MS
  return Math.min(DEFERRED_LOOKUP_MAX_DELAY_MS, DEFERRED_LOOKUP_INITIAL_DELAY_MS * 2 ** (attempt - 1))
}

export function submitFailureCode(task: TaskRecord): string {
  const error = task.errorJson
  if (isRecord(error) && (error.submitCode ?? error.code) === 'SUBMIT_TIMEOUT') return 'SUBMIT_TIMEOUT'
  return 'SUBMIT_UNAVAILABLE'
}

export function canResubmit(policy: TaskRetryPolicy, attempts: number, code: string): boolean {
  const reason = code === 'SUBMIT_TIMEOUT' ? 'TIMEOUT' : 'UNAVAILABLE'
  return attempts < policy.maxAttempts && policy.retryOn.includes(reason)
}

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
  if (!isRecord(task.errorJson)) return false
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
  readonly submitPending: boolean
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
    ...(input.via === 'key' ? { submitCode: submitFailureCode(task) } : {}),
    ...(nextAt === null ? {} : { nextLookupAt: nextAt.toISOString() }),
  }
  return {
    submitPending: retryable && canResubmit(request.retryPolicy, task.localAttempts, submitFailureCode(task)),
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
  const { runtime, task } = input
  // 两种查单都在请求前取得 input.now。失败后再计退避，时钟回拨时保留调用方时间下界。
  const now = new Date(Math.max(input.now.getTime(), Date.now()))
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
          status: plan.submitPending ? 'pending' : 'blocked',
          nextAttemptAt: plan.submitPending ? plan.nextAt : null,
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
