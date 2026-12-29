import { getRemakePlan, patchRemakePlan, requestRemakeGrant } from '../../../lib/remake-plan-client.ts'
import { requestFingerprint, unexpectedFailure } from './remake-request-control.ts'
import { submitRunAction, submitTriggerRun } from './remake-replica-actions.ts'
import {
  confirmRecovery,
  isWritableIdle,
  runStatus,
  type ReplicaRuntime,
  type ReplicaScope,
} from './remake-replica-runtime.ts'
import type { SoundPatch } from './RemakeAudio.tsx'

type TriggerRunRequest = {
  scope: ReplicaScope
  kind: 'preview' | 'export'
  planId: string
  fingerprint: string
}

async function refreshTriggerRun(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  planId: string,
  runId: string,
): Promise<boolean> {
  runtime.setSelectedRunId(runId)
  runtime.setGrant(null)
  const refreshed = await getRemakePlan(scope.workspaceId, scope.projectId, planId)
  if (!runtime.isCurrent(scope)) return false
  if (refreshed.ok && runtime.canWriteNow(scope)) runtime.syncDetail(refreshed.value)
  return true
}

async function applyTriggerRunResult(
  runtime: ReplicaRuntime,
  request: TriggerRunRequest,
  result: Awaited<ReturnType<typeof submitTriggerRun>>,
): Promise<void> {
  if (!runtime.isCurrent(request.scope)) return
  if (!result.ok) {
    if (result.error.status > 0) runtime.vault.release(request.fingerprint)
    runtime.reportFailure(result.error, request.scope)
    return
  }
  runtime.vault.release(request.fingerprint)
  if (!runtime.canWriteNow(request.scope)) return
  const shouldNotify = await refreshTriggerRun(runtime, request.scope, request.planId, result.value.runId)
  if (shouldNotify) runtime.setStatus(runStatus(result.value, request.kind))
}

function canStartTrigger(runtime: ReplicaRuntime, scope: ReplicaScope): boolean {
  return (
    isWritableIdle(runtime, scope) &&
    !runtime.soundRef.current.dirty &&
    !runtime.shotsDirtyRef.current &&
    !runtime.soundRef.current.invalid
  )
}

export async function triggerReplicaRun(runtime: ReplicaRuntime, kind: 'preview' | 'export'): Promise<void> {
  const currentDetail = runtime.detailRef.current
  const scope = runtime.scopeRef.current
  if (!currentDetail || !canStartTrigger(runtime, scope)) return
  if (!runtime.soundRef.current.confirmRun() || !runtime.beginBusy(kind)) return
  runtime.mutationEpochRef.current += 1
  runtime.setStatus({
    state: 'loading',
    message: kind === 'preview' ? '正在生成预览图…' : '正在渲染并打包复刻成片…',
  })
  const engine = runtime.selectedEngine
  const planId = currentDetail.plan.planId
  const fingerprint = requestFingerprint({
    action: 'trigger-run',
    workspaceId: scope.workspaceId,
    projectId: scope.projectId,
    planId,
    version: currentDetail.plan.latestVersion,
    kind,
    engine,
  })
  const requestKey = runtime.vault.acquire(kind === 'preview' ? 'prev' : 'exp', fingerprint)
  try {
    const result = await submitTriggerRun({
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      detail: currentDetail,
      kind,
      engine,
      requestKey,
    })
    await applyTriggerRunResult(runtime, { scope, kind, planId, fingerprint }, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(kind)
  }
}

async function runGrantAction(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  planId: string,
  runId: string,
): Promise<void> {
  if (!runtime.beginBusy(`grant-${runId}`)) return
  try {
    const result = await requestRemakeGrant(scope.workspaceId, scope.projectId, planId, runId)
    if (!runtime.isCurrent(scope)) return
    if (!result.ok) {
      runtime.reportFailure(result.error, scope)
      return
    }
    runtime.setGrant(result.value)
    runtime.setSelectedRunId(runId)
    runtime.setStatus({ state: 'success', message: '已签发短时下载授权' })
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(`grant-${runId}`)
  }
}

async function applyLifecycleRunResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  action: 'cancel' | 'recover',
  planId: string,
  result: Awaited<ReturnType<typeof submitRunAction>>,
): Promise<void> {
  if (!runtime.isCurrent(scope)) return
  if (!result.ok) {
    runtime.reportFailure(result.error, scope)
    return
  }
  if (!runtime.canWriteNow(scope)) return
  const refreshed = await getRemakePlan(scope.workspaceId, scope.projectId, planId)
  if (!runtime.isCurrent(scope)) return
  if (refreshed.ok && runtime.canWriteNow(scope)) runtime.syncDetail(refreshed.value)
  runtime.setStatus({
    state: result.value.status === 'failed' ? 'error' : 'success',
    message: action === 'cancel' ? '已取消复刻运行' : `已完成中断恢复（attempt ${result.value.attempt}）`,
  })
}

async function runLifecycleAction(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  detail: NonNullable<ReplicaRuntime['detailRef']['current']>,
  runId: string,
  action: 'cancel' | 'recover',
): Promise<void> {
  if (!runtime.canWriteNow(scope) || runtime.soundRef.current.dirty || runtime.shotsDirtyRef.current) {
    return
  }
  if (action === 'recover' && !confirmRecovery(detail, runId, runtime.soundRef.current)) return
  if (!runtime.beginBusy(`${action}-${runId}`)) return
  runtime.mutationEpochRef.current += 1
  try {
    const result = await submitRunAction(
      scope.workspaceId,
      scope.projectId,
      detail.plan.planId,
      runId,
      action,
    )
    await applyLifecycleRunResult(runtime, scope, action, detail.plan.planId, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(`${action}-${runId}`)
  }
}

export async function runReplicaAction(
  runtime: ReplicaRuntime,
  runId: string,
  action: 'cancel' | 'recover' | 'grant',
): Promise<void> {
  const currentDetail = runtime.detailRef.current
  const scope = runtime.scopeRef.current
  if (!currentDetail || runtime.busyRef.current !== null) return
  if (action === 'grant') return runGrantAction(runtime, scope, currentDetail.plan.planId, runId)
  return runLifecycleAction(runtime, scope, currentDetail, runId, action)
}

function applySaveAudioResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  result: Awaited<ReturnType<typeof patchRemakePlan>>,
): void {
  if (!runtime.isCurrent(scope)) return
  if (!result.ok) {
    runtime.reportFailure(result.error, scope)
    return
  }
  if (!runtime.canWriteNow(scope)) return
  runtime.syncDetail(result.value)
  runtime.setStatus({
    state: 'success',
    message: '声音设置已保存为 v' + result.value.version.version + '，可预览或导出。',
  })
}

export async function saveReplicaAudio(runtime: ReplicaRuntime, input: SoundPatch): Promise<void> {
  const currentDetail = runtime.detailRef.current
  const scope = runtime.scopeRef.current
  if (
    !currentDetail ||
    !isWritableIdle(runtime, scope) ||
    runtime.shotsDirtyRef.current ||
    !runtime.soundRef.current.dirty ||
    runtime.soundRef.current.invalid
  ) {
    return
  }
  if (!runtime.beginBusy('audio')) return
  runtime.mutationEpochRef.current += 1
  try {
    const result = await patchRemakePlan(scope.workspaceId, scope.projectId, currentDetail.plan.planId, {
      ...input,
      expectedVersion: currentDetail.version.version,
    })
    applySaveAudioResult(runtime, scope, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy('audio')
  }
}

export function setReplicaUploading(runtime: ReplicaRuntime, uploading: boolean): boolean {
  if (uploading) return runtime.beginBusy('upload-audio')
  runtime.endBusy('upload-audio')
  return true
}
