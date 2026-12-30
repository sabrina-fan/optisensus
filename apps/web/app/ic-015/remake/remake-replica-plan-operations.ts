import { speechOrder } from './remake-replica-speech.ts'
import { getRemakePlan, listRemakeEngines, listRemakePlans } from '../../../lib/remake-plan-client.ts'
import { isWriteDenied, requestFingerprint, unexpectedFailure } from './remake-request-control.ts'
import {
  replicaCreatePayload,
  submitAnalysisAction,
  submitCreatePlan,
  type ReplicaCreateForm,
} from './remake-replica-actions.ts'
import {
  isReadReplyCurrent,
  isWritableIdle,
  type ReplicaRuntime,
  type ReplicaScope,
} from './remake-replica-runtime.ts'

function applyEngines(runtime: ReplicaRuntime, result: Awaited<ReturnType<typeof listRemakeEngines>>): void {
  if (result.ok) runtime.setEngines(result.value)
  else if (isWriteDenied(result.error)) runtime.denyWrite()
}

function clearReplicaDetail(runtime: ReplicaRuntime): void {
  runtime.setDetail(null)
  runtime.detailRef.current = null
  runtime.setDraftShots([])
  runtime.setSelectedRunId(null)
  runtime.setGrant(null)
  runtime.resetSound()
}

async function applyPlanList(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  listResult: Awaited<ReturnType<typeof listRemakePlans>>,
  isReadCurrent: () => boolean,
): Promise<void> {
  if (!listResult.ok) {
    runtime.reportFailure(listResult.error, scope)
    return
  }
  runtime.setPlans(listResult.value)
  if (listResult.value.length === 0) {
    clearReplicaDetail(runtime)
    return
  }
  const fetched = await getRemakePlan(scope.workspaceId, scope.projectId, listResult.value[0]!.planId)
  if (!isReadCurrent()) return
  if (!fetched.ok) {
    runtime.reportFailure(fetched.error, scope)
    return
  }
  runtime.syncDetail(fetched.value)
}

export async function loadReplicaWorkspace(runtime: ReplicaRuntime): Promise<void> {
  const scope = { ...runtime.scopeRef.current }
  runtime.readSeqRef.current += 1
  const seq = runtime.readSeqRef.current
  const epoch = runtime.mutationEpochRef.current
  const isReadCurrent = () => isReadReplyCurrent(runtime, scope, seq, epoch)
  if (!scope.workspaceId || !scope.projectId || !scope.referenceId) {
    runtime.reset()
    return
  }
  try {
    const [engines, plans] = await Promise.all([
      listRemakeEngines(scope.workspaceId, scope.projectId),
      listRemakePlans(scope.workspaceId, scope.projectId, scope.referenceId),
    ])
    if (!isReadCurrent()) return
    applyEngines(runtime, engines)
    await applyPlanList(runtime, scope, plans, isReadCurrent)
  } catch (error) {
    if (isReadCurrent()) runtime.reportFailure(unexpectedFailure('读取复刻计划失败：', error), scope)
  }
}

function applyCreatePlanResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  result: Awaited<ReturnType<typeof submitCreatePlan>>,
  order: { complete: () => void; persistent: boolean },
): void {
  if (!runtime.isCurrent(scope)) return
  if (!result.ok) {
    if (!order.persistent && result.error.status > 0) order.complete()
    runtime.reportFailure(result.error, scope)
    return
  }
  order.complete()
  if (!runtime.canWriteNow(scope)) return
  runtime.syncDetail(result.value)
  runtime.setStatus({
    state: 'success',
    message: `已生成复刻分镜（${result.value.version.snapshot.shots.length} 镜，v${result.value.version.version}）`,
  })
}

function creationAllowed(runtime: ReplicaRuntime, scope: ReplicaScope) {
  return isWritableIdle(runtime, scope) && !runtime.soundRef.current.dirty && !runtime.shotsDirtyRef.current
}

export async function createReplicaPlan(runtime: ReplicaRuntime, input: ReplicaCreateForm): Promise<void> {
  const scope = runtime.scopeRef.current
  const currentReference = runtime.propsRef.current.reference
  if (!currentReference || !creationAllowed(runtime, scope)) return
  if (!runtime.beginBusy('create')) return
  runtime.mutationEpochRef.current += 1
  runtime.setStatus({ state: 'loading', message: '正在分析参考片…' })
  const payload = replicaCreatePayload(currentReference, input)
  const fingerprint = requestFingerprint({
    action: 'create-plan',
    workspaceId: scope.workspaceId,
    projectId: scope.projectId,
    payload,
  })
  try {
    const order = input.speech
      ? await speechOrder(scope.workspaceId, input.speech, fingerprint)
      : {
          key: runtime.vault.acquire('rmp', fingerprint),
          complete: () => runtime.vault.release(fingerprint),
          persistent: false,
        }
    if (!runtime.canWriteNow(scope)) return
    const result = await submitCreatePlan(
      scope.workspaceId,
      scope.projectId,
      currentReference,
      input,
      order.key,
    )
    applyCreatePlanResult(runtime, scope, result, order)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy('create')
  }
}

function applySelectPlanResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  seq: number,
  epoch: number,
  result: Awaited<ReturnType<typeof getRemakePlan>>,
): void {
  if (!isReadReplyCurrent(runtime, scope, seq, epoch)) return
  if (!result.ok) {
    runtime.reportFailure(result.error, scope)
    return
  }
  runtime.syncDetail(result.value)
}

export async function selectReplicaPlan(runtime: ReplicaRuntime, planId: string): Promise<void> {
  const scope = runtime.scopeRef.current
  if (runtime.busyRef.current !== null || runtime.soundRef.current.dirty || runtime.shotsDirtyRef.current) {
    return
  }
  if (!runtime.beginBusy('load')) return
  runtime.readSeqRef.current += 1
  const seq = runtime.readSeqRef.current
  const epoch = runtime.mutationEpochRef.current
  try {
    const result = await getRemakePlan(scope.workspaceId, scope.projectId, planId)
    applySelectPlanResult(runtime, scope, seq, epoch, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy('load')
  }
}

function applyAnalysisResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  action: 'reconcile' | 'cancel',
  result: Awaited<ReturnType<typeof submitAnalysisAction>>,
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
    message: action === 'reconcile' ? '已刷新分析状态' : '已取消分析任务',
  })
}

export async function runReplicaAnalysis(
  runtime: ReplicaRuntime,
  action: 'reconcile' | 'cancel',
): Promise<void> {
  const currentDetail = runtime.detailRef.current
  const scope = runtime.scopeRef.current
  if (
    !currentDetail ||
    !isWritableIdle(runtime, scope) ||
    runtime.soundRef.current.dirty ||
    runtime.shotsDirtyRef.current
  ) {
    return
  }
  if (!runtime.beginBusy(`analysis-${action}`)) return
  runtime.mutationEpochRef.current += 1
  try {
    const result = await submitAnalysisAction(
      scope.workspaceId,
      scope.projectId,
      currentDetail.plan.planId,
      action,
    )
    applyAnalysisResult(runtime, scope, action, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(`analysis-${action}`)
  }
}
