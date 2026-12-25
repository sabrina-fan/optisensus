import { randomUUID } from 'node:crypto'
import { isIdentifier } from './access-policy.js'
import { frameIntentDigest, MAX_FRAME_ATTACHMENTS } from './frame-job-policy.js'
import type { FrameStudioService } from './frame-studio.service.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { currentTraceId } from './observability-context.js'
import { taskRequestOf, type TaskRequest } from './task-policy.js'
import { applyAuthorizationUpdate, recordRenewal } from './task-authorization.js'
import { lookupAndResume } from './task-lookup.js'
import { recordLookupFailure } from './task-lookup-retry.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'
import { syncExecution } from './task-execution.js'
import { isTerminalTaskStatus, type TaskRecord, type TaskScope } from './task-records.js'
import { exactBody, failure, isRecord, requireTask, type TaskRuntime } from './task-service-shared.js'
import type { TaskStore } from './task-store.js'

export type FrameJobActionDeps = {
  readonly store: TaskStore
  readonly scope: TaskScope
  readonly runtime: TaskRuntime
  readonly studio: FrameStudioService
  readonly taskId: string
  readonly actorId: string
}

function parseFutureExpiry(value: unknown): Date {
  if (typeof value !== 'string') failure('INVALID_INPUT')
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) failure('INVALID_INPUT')
  if (ms <= Date.now()) failure('SOURCE_AUTHORIZATION_INVALID')
  return new Date(ms)
}

function parseAuthorizationInput(body: unknown): Date {
  const row = exactBody(body, ['authorizationExpiresAt'])
  return parseFutureExpiry(row.authorizationExpiresAt)
}

function parseRetryInput(body: unknown): {
  readonly intentKey: string
  readonly expiresAt: Date
} {
  const row = exactBody(body, ['intentKey', 'authorizationExpiresAt'])
  if (!isIdentifier(row.intentKey)) failure('INVALID_INPUT')
  return { intentKey: row.intentKey, expiresAt: parseFutureExpiry(row.authorizationExpiresAt) }
}

function needsKeyLookup(task: TaskRecord): boolean {
  return task.submissionUnknown || (task.localAttempts > 0 && task.status === 'dispatching')
}

function lookupPending(task: TaskRecord): boolean {
  return (
    task.executionId === null && (task.status === 'dispatching' || task.status === 'awaiting_verification')
  )
}

async function recordLocalRenewal(
  runtime: TaskRuntime,
  task: TaskRecord,
  expiresAt: Date,
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.authorization_renewed',
      {
        authorizationExpiresAt: expiresAt.toISOString(),
        state: 'active',
        via: 'local',
        sameIntentKey: true,
      },
      now,
    )
  })
}

async function lookupBeforeRenewal(
  input: FrameJobActionDeps,
  task: TaskRecord,
  now: Date,
): Promise<TaskRecord> {
  await lookupAndResume(input.runtime, task, now)
  const refreshed = await requireTask(input.store, input.scope, task.id)
  if (isTerminalConflictFrozen(refreshed)) failure('AUTHORIZATION_CONFLICT')
  if (isTerminalTaskStatus(refreshed.status)) failure('TASK_ALREADY_TERMINAL')
  if (lookupPending(refreshed)) failure('AUTHORIZATION_CONFLICT')
  return refreshed
}

async function renewLocalAuthorization(
  input: FrameJobActionDeps,
  task: TaskRecord,
  expiresAt: Date,
  now: Date,
): Promise<void> {
  await applyAuthorizationUpdate(input.runtime, task, { expiresAt, state: 'active' }, now)
  await recordLocalRenewal(input.runtime, task, expiresAt, now)
}

async function renewExecutionAuthorization(
  input: FrameJobActionDeps,
  task: TaskRecord,
  expiresAt: Date,
  now: Date,
): Promise<void> {
  const got = await input.runtime.gateway.get(task)
  if (got.kind !== 'found') {
    await recordLookupFailure({
      runtime: input.runtime,
      task,
      now,
      code: got.kind === 'not_found' ? 'LOOKUP_NOT_FOUND' : 'LOOKUP_UNAVAILABLE',
      reason: got.kind === 'not_found' ? 'execution_get_404' : 'timeout-or-unavailable',
      via: 'execution',
    })
    failure('AUTHORIZATION_CONFLICT')
  }
  if (
    got.execution.status === 'succeeded' ||
    got.execution.status === 'failed' ||
    got.execution.status === 'cancelled'
  ) {
    await syncExecution(input.runtime, task, now)
    const refreshed = await requireTask(input.store, input.scope, task.id)
    if (isTerminalTaskStatus(refreshed.status)) failure('TASK_ALREADY_TERMINAL')
    failure('AUTHORIZATION_CONFLICT')
  }
  const renewedTask: TaskRecord = { ...task, authorizationExpiresAt: expiresAt }
  const outcome = await input.runtime.gateway.renew(renewedTask, expiresAt, Math.max(1, task.localAttempts))
  await recordRenewal(input.runtime, task, { expiresAt, state: 'active' }, outcome, now)
  if (outcome.kind !== 'renewed') failure('AUTHORIZATION_CONFLICT')
}

export async function renewFrameAuthorization(
  input: FrameJobActionDeps & { readonly body: unknown },
): Promise<void> {
  const expiresAt = parseAuthorizationInput(input.body)
  const initial = await requireTask(input.store, input.scope, input.taskId)
  if (isTerminalConflictFrozen(initial)) failure('AUTHORIZATION_CONFLICT')
  if (isTerminalTaskStatus(initial.status)) failure('TASK_ALREADY_TERMINAL')
  await input.studio.verifyFrameAuthorization(input.scope, input.actorId, initial)
  const now = new Date()
  const task = needsKeyLookup(initial) ? await lookupBeforeRenewal(input, initial, now) : initial
  if (task.executionId === null) {
    await renewLocalAuthorization(input, task, expiresAt, now)
    return
  }
  await renewExecutionAuthorization(input, task, expiresAt, now)
}

async function existingRetry(
  input: FrameJobActionDeps & { readonly body: unknown },
  intentKey: string,
  digest: string,
): Promise<{ readonly jobId: string; readonly replayed: boolean }> {
  const existingId = await input.store.findIntent(input.scope, 'media.frame', intentKey)
  if (existingId === null) failure('INTENT_CONFLICT')
  const existing = await input.store.findTask(input.scope, existingId)
  if (existing === null || existing.requestDigest !== digest) failure('INTENT_CONFLICT')
  return { jobId: existing.id, replayed: true }
}

async function recordManualRetryRequested(
  store: TaskStore,
  scope: TaskScope,
  task: TaskRecord,
  input: {
    readonly newJobId: string
    readonly intentKey: string
    readonly actorId: string
    readonly parsed: Date
    readonly now: Date
  },
): Promise<void> {
  await store.transaction(async (tx) => {
    await tx.insertEvent(
      scope,
      task.id,
      'frame.manual_retry_requested',
      {
        previousJobId: task.id,
        newJobId: input.newJobId,
        newIntentKey: input.intentKey,
        actorId: input.actorId,
        authorizationExpiresAt: input.parsed.toISOString(),
        originalStatus: task.status,
        originalError: task.errorJson,
        requestedAt: input.now.toISOString(),
        oldExecutionId: task.executionId,
        oldOutputPreserved: isRecord(task.outputJson),
      },
      input.now,
    )
  })
}

export async function retryFailedFrameJob(
  input: FrameJobActionDeps & {
    readonly body: unknown
    readonly projectVersion: number
  },
): Promise<{ readonly jobId: string; readonly replayed: boolean }> {
  const parsed = parseRetryInput(input.body)
  const task = await requireTask(input.store, input.scope, input.taskId)
  if (task.createdByUserId !== input.actorId) failure('TASK_ACTION_FORBIDDEN')
  if (task.status !== 'failed') failure('TASK_NOT_FAILED')
  const original = taskRequestOf(task.requestJson)
  const frameContext = original.frameContext
  if (frameContext === undefined) failure('SOURCE_NOT_READY')
  if (frameContext.projectRevision !== input.projectVersion) failure('PROJECT_REVISION_STALE')
  if (frameContext.attachmentsBefore >= MAX_FRAME_ATTACHMENTS) failure('ATTACHMENT_LIMIT_REACHED')
  const request: TaskRequest = {
    ...original,
    source: { ...original.source, authorizationExpiresAt: parsed.expiresAt.toISOString() },
  }
  const digest = sha256Hex(canonicalJson(request))
  const intentDigest = frameIntentDigest(request)
  await input.studio.verifyFrameCreate(input.scope, input.actorId, {
    intentKey: parsed.intentKey,
    attachmentsBefore: frameContext.attachmentsBefore,
    request,
    digest,
    intentDigest,
    ...(request.attachments === undefined ? {} : { attachments: request.attachments }),
  })
  const existingId = await input.store.findIntent(input.scope, 'media.frame', parsed.intentKey)
  if (existingId !== null) return existingRetry(input, parsed.intentKey, digest)
  const now = new Date()
  const result = await input.store.createOrGet({
    taskId: `tsk_${randomUUID()}`,
    scope: input.scope,
    userId: input.actorId,
    intentKey: parsed.intentKey,
    request,
    digest,
    traceId: currentTraceId() ?? task.traceId,
    now,
  })
  if (result.kind === 'conflict') return existingRetry(input, parsed.intentKey, digest)
  await recordManualRetryRequested(input.store, input.scope, task, {
    newJobId: result.task.id,
    intentKey: parsed.intentKey,
    actorId: input.actorId,
    parsed: parsed.expiresAt,
    now,
  })
  return { jobId: result.task.id, replayed: result.kind === 'replayed' }
}
