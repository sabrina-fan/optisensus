import { AccessError } from '../access-policy.js'
import type { PlatformCaller } from '../platform-assets.client.js'
import type { ModelInvocationView } from '../mp-005-views.js'
import { JmError } from './errors.js'
import { errorInfo } from './generation-budget.js'
import type { JmGenerationRecord, JmGenerationState } from './generation-types.js'
import { recordOfAttempt, stateOf } from './generation-view.js'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { JM_MODEL_PURPOSE, type JmTaskRecord } from './types.js'

export type ReconcileOutcome = {
  task: JmTaskRecord
  state: JmGenerationState
  record: JmGenerationRecord
}

export function taskContextOf(task: JmTaskRecord): JmProjectContext {
  return {
    userId: task.createdByUserId,
    scope: {
      workspaceId: task.workspaceId,
      ownerNamespace: task.ownerNamespace,
      workbench: task.workbench,
      projectId: task.projectId,
    },
  }
}

export function originalCallerOf(record: JmGenerationRecord, fallback: JmProjectContext): PlatformCaller {
  const origin = record.origin
  if (origin === null) return callerOf(fallback)
  return { ownerNamespace: origin.ownerNamespace, actorId: origin.actorId }
}

export function originalContextOf(
  task: JmTaskRecord,
  record: JmGenerationRecord,
  fallback: JmProjectContext,
): JmProjectContext {
  const origin = record.origin
  if (origin === null) return fallback
  return {
    userId: origin.actorId,
    scope: {
      workspaceId: task.workspaceId,
      ownerNamespace: origin.ownerNamespace,
      workbench: task.workbench,
      projectId: origin.projectId,
    },
  }
}

export function invocationMatches(record: JmGenerationRecord, invocation: ModelInvocationView): boolean {
  if (invocation.purpose !== JM_MODEL_PURPOSE) return false
  if (invocation.profileKey !== record.profileKey) return false
  if (invocation.configVersion !== record.configVersion) return false
  if ((record.provider ?? invocation.provider) !== invocation.provider) return false
  if (invocation.modelId !== record.modelId) return false
  return sameInvocationIds(record, invocation)
}
function sameInvocationIds(record: JmGenerationRecord, invocation: ModelInvocationView) {
  if (record.invocationId !== null && invocation.invocationId !== record.invocationId) return false
  return (
    record.providerRequestId === null ||
    invocation.providerRequestId === null ||
    record.providerRequestId === invocation.providerRequestId
  )
}

export async function loadOutcome(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  attemptId: string,
): Promise<ReconcileOutcome> {
  const task = await deps.store.taskById(taskId, context.scope)
  if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
  const state = stateOf(task)
  const record = recordOfAttempt(state, attemptId)
  if (!record) throw new JmError('JM_GENERATION_NOT_FOUND', '未找到对应的生成记录')
  return { task, state, record }
}

export function isNotFound(error: unknown): boolean {
  return error instanceof AccessError && error.code === 'MODEL_INVOCATION_NOT_FOUND'
}

export function errorMessageOf(error: unknown): string {
  return errorInfo(error).message
}

export function budgetCanResume(task: JmTaskRecord, record: JmGenerationRecord): boolean {
  const request = task.budgetRequests.find((entry) => entry.idempotencyKey === record.budgetRequestKey)
  if (!request || (request.status !== 'reserved' && request.status !== 'review_required')) return false
  return (
    request.segmentIndex === record.segmentIndex &&
    request.modelId === record.modelId &&
    request.modelProfileKey === record.profileKey &&
    request.modelConfigVersion === record.configVersion &&
    request.durationSec === record.durationSec &&
    request.resolution === record.resolution &&
    request.aspectRatio === record.aspectRatio
  )
}

export function samePendingInvocation(record: JmGenerationRecord, invocation: ModelInvocationView): boolean {
  if (invocation.status !== 'pending' && invocation.status !== 'running') return false
  if (record.status !== invocation.status) return false
  if (record.errorCode !== (invocation.error?.code === 'JIMENG_NEED_LOGIN' ? 'JIMENG_NEED_LOGIN' : null))
    return false
  if (!record.invocationId || !invocationMatches(record, invocation)) return false
  const provider = invocation.providerRequestId ?? record.providerRequestId
  return record.providerRequestId === provider
}
