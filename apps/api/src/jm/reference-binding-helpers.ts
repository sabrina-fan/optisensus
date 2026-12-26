import { withBudgetTaskLock } from './budget-settle.ops.js'
import { randomUUID } from 'node:crypto'
import type { PlatformCaller } from '../platform-assets.client.js'
import { JmError } from './errors.js'
import { releaseQuietly, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { drainOutbox } from './outbox.js'
import {
  assertReferenceEditable,
  planReferenceChange,
  REFERENCE_LOCK_MESSAGE,
  type JmReferenceRole,
  type ReferenceChangePlan,
} from './reference-policy.js'
import type {
  JmApplyReferenceBindingInput,
  JmReferenceHistoryEntry,
  JmReferenceProcessedRecord,
  JmReferenceSourceRecord,
  JmTaskReferenceRecord,
} from './reference-types.js'
import { referenceResponseOf, referenceStateResponse } from './reference-views.js'
import type { JmTaskRecord } from './types.js'

export type ReferenceBindingResult = {
  task: JmTaskRecord
  reference: JmTaskReferenceRecord
}

type ReferenceBindingUpload = {
  uploadId: string | null
  uploadSourceVersionId: string | null
  uploadSha256: string | null
}

export type CommitReferenceBindingInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  role: JmReferenceRole
  caller: PlatformCaller
  current: JmTaskReferenceRecord | null
  active: JmTaskReferenceRecord | null
  referenceId: string
  nextRevision: number
  processed: JmReferenceProcessedRecord
  holderId: string
  source: JmReferenceSourceRecord
  expectedVersion: number
  upload: ReferenceBindingUpload
  nowDate: Date
  nowIso: string
}

type BindingHistoryInput = {
  active: JmTaskReferenceRecord | null
  processed: JmReferenceProcessedRecord
  nextRevision: number
  nowIso: string
  staleIndexes: readonly number[]
}

type BindingProvenanceInput = BindingHistoryInput & {
  current: JmTaskReferenceRecord | null
}

type BindingPlanInput = {
  task: JmTaskRecord
  role: JmReferenceRole
  active: JmTaskReferenceRecord | null
  nextRevision: number
  platformVersionId: string
  nowIso: string
}

export function withEditableReferences<T>(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  write: () => Promise<T>,
): Promise<T> {
  // 预留入账与任务版本递增分两步完成，不能仅依赖版本。仅在落库阶段与预留和回片串行。
  return withBudgetTaskLock(
    deps,
    context,
    task.id,
    async (_tx, latest) => {
      assertReferenceEditable(latest)
      assertTaskVersion(latest, task.version)
      return write()
    },
    { lockGeneration: true },
  )
}

export function assertTaskVersion(task: JmTaskRecord, expectedVersion: number): void {
  if (task.version !== expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
}

export async function currentReferencePair(
  deps: JmOperationDeps,
  task: JmTaskRecord,
  context: JmProjectContext,
  role: JmReferenceRole,
): Promise<{
  current: JmTaskReferenceRecord | null
  active: JmTaskReferenceRecord | null
}> {
  const references = await deps.store.taskReferences(task.id, context.scope)
  const current = references.find((entry) => entry.role === role) ?? null
  const active = current !== null && current.status === 'active' ? current : null
  return { current, active }
}

export function nextReferenceIdentity(current: JmTaskReferenceRecord | null): {
  referenceId: string
  nextRevision: number
} {
  const referenceId = current?.id ?? `jmr_${randomUUID()}`
  const nextRevision = current === null ? 1 : current.revision + 1
  return { referenceId, nextRevision }
}

export function holderIdFor(referenceId: string, revision: number): string {
  return `jm-ref:${referenceId}:${revision}`
}

function bindingHistoryEntry(input: BindingHistoryInput): JmReferenceHistoryEntry {
  if (input.active !== null) {
    return {
      event: 'replaced',
      revision: input.nextRevision,
      platformVersionId: input.processed.platformVersionId,
      at: input.nowIso,
      previousRevision: input.active.revision,
      staleSegmentIndexes: [...input.staleIndexes],
    }
  }
  return {
    event: 'bound',
    revision: input.nextRevision,
    platformVersionId: input.processed.platformVersionId,
    at: input.nowIso,
  }
}

function bindingReleasedVersion(
  current: JmTaskReferenceRecord | null,
  processed: JmReferenceProcessedRecord,
): { id: string; platformVersionId: string; holderId: string } | null {
  if (current === null) return null
  if (current.processed.platformVersionId === processed.platformVersionId) return null
  return {
    id: `obx_${randomUUID()}`,
    platformVersionId: current.processed.platformVersionId,
    holderId: current.processed.holderId,
  }
}

function bindingProvenance(input: BindingProvenanceInput): {
  history: JmReferenceHistoryEntry[]
  release: { id: string; platformVersionId: string; holderId: string } | null
} {
  return {
    history: [...(input.current?.history ?? []), bindingHistoryEntry(input)],
    release: bindingReleasedVersion(input.current, input.processed),
  }
}

function referenceBindingPlan(input: BindingPlanInput): ReferenceChangePlan {
  return planReferenceChange({
    segments: input.task.segments,
    spent: input.task.spent,
    role: input.role,
    mode: input.active !== null ? 'replace' : 'bind',
    nextRevision: input.nextRevision,
    platformVersionId: input.platformVersionId,
    now: input.nowIso,
    tour: input.task.kind === 'tour',
  })
}

async function applyBindingWithRelease(
  input: CommitReferenceBindingInput,
  binding: JmApplyReferenceBindingInput,
): Promise<ReferenceBindingResult> {
  try {
    return await withEditableReferences(input.deps, input.context, input.task, () =>
      input.deps.store.applyReferenceBinding(binding),
    )
  } catch (error) {
    await releaseQuietly(input.deps.platform, input.caller, input.processed.platformVersionId, input.holderId)
    throw error
  }
}

export async function referenceChangeResult(
  deps: JmOperationDeps,
  context: JmProjectContext,
  result: ReferenceBindingResult,
  replaced: boolean,
  plan: ReferenceChangePlan,
): Promise<Record<string, unknown>> {
  const state = await referenceStateResponse(deps.store, result.task, context.scope)
  return {
    changed: true,
    replaced,
    task_version: result.task.version,
    stale_segment_indexes: plan.staleIndexes,
    blocked_segment_indexes: [],
    unchanged_segment_indexes: plan.unchangedIndexes,
    reference: referenceResponseOf(result.reference),
    ...state,
  }
}

export function removedHistoryEntry(
  current: JmTaskReferenceRecord,
  nowIso: string,
  staleSegmentIndexes: readonly number[],
): JmReferenceHistoryEntry {
  return {
    event: 'removed',
    revision: current.revision,
    platformVersionId: current.processed.platformVersionId,
    at: nowIso,
    staleSegmentIndexes: [...staleSegmentIndexes],
  }
}

export async function unchangedReferenceResult(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  active: JmTaskReferenceRecord,
): Promise<Record<string, unknown>> {
  return {
    changed: false,
    replaced: false,
    task_version: task.version,
    stale_segment_indexes: [],
    blocked_segment_indexes: [],
    unchanged_segment_indexes: [],
    reference: referenceResponseOf(active),
    ...(await referenceStateResponse(deps.store, task, context.scope)),
  }
}

function bindingWriteInput(
  input: CommitReferenceBindingInput,
  plan: ReferenceChangePlan,
  provenance: {
    history: JmReferenceHistoryEntry[]
    release: { id: string; platformVersionId: string; holderId: string } | null
  },
): JmApplyReferenceBindingInput {
  return {
    taskId: input.task.id,
    scope: input.context.scope,
    expectedVersion: input.expectedVersion,
    role: input.role,
    referenceId: input.referenceId,
    revision: input.nextRevision,
    source: input.source,
    processed: input.processed,
    history: provenance.history,
    segments: plan.segments,
    uploadId: input.upload.uploadId,
    uploadSourceVersionId: input.upload.uploadSourceVersionId,
    uploadSha256: input.upload.uploadSha256,
    release: provenance.release,
    actorUserId: input.context.userId,
    now: input.nowDate,
  }
}

export async function commitReferenceBinding(
  input: CommitReferenceBindingInput,
): Promise<Record<string, unknown>> {
  const plan = referenceBindingPlan({
    task: input.task,
    role: input.role,
    active: input.active,
    nextRevision: input.nextRevision,
    platformVersionId: input.processed.platformVersionId,
    nowIso: input.nowIso,
  })
  if (plan.blocked) {
    await releaseQuietly(input.deps.platform, input.caller, input.processed.platformVersionId, input.holderId)
    throw new JmError('JM_TASK_LOCKED', plan.message ?? REFERENCE_LOCK_MESSAGE)
  }
  const provenance = bindingProvenance({
    current: input.current,
    active: input.active,
    processed: input.processed,
    nextRevision: input.nextRevision,
    nowIso: input.nowIso,
    staleIndexes: plan.staleIndexes,
  })
  const result = await applyBindingWithRelease(input, bindingWriteInput(input, plan, provenance))
  await drainOutbox(input.deps, input.context)
  return referenceChangeResult(input.deps, input.context, result, input.active !== null, plan)
}
