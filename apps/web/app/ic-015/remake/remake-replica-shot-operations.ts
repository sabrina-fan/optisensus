import type { RemakePlanShot } from '../../../lib/remake-plan-types.ts'
import { unexpectedFailure } from './remake-request-control.ts'
import { submitReplaceShotFile, submitReviewShot, submitSaveShot } from './remake-replica-actions.ts'
import { isWritableIdle, type ReplicaRuntime, type ReplicaScope } from './remake-replica-runtime.ts'

export function updateReplicaShotDraft(
  runtime: ReplicaRuntime,
  index: number,
  patch: Partial<RemakePlanShot>,
): void {
  const scope = runtime.scopeRef.current
  if (
    !runtime.canWriteNow(scope) ||
    runtime.busyRef.current !== null ||
    runtime.soundRef.current.dirty ||
    !runtime.mountedRef.current
  ) {
    return
  }
  runtime.setDraftShots((current) =>
    current.map((shot) => (shot.index === index ? { ...shot, ...patch } : shot)),
  )
}

function applySaveShotResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  index: number,
  result: Awaited<ReturnType<typeof submitSaveShot>>,
): void {
  if (!runtime.isCurrent(scope)) return
  if (!result.ok) {
    runtime.reportFailure(result.error, scope)
    return
  }
  if (!runtime.canWriteNow(scope)) return
  runtime.syncDetail(result.value, { preserveShotIndex: index })
  runtime.setStatus({
    state: 'success',
    message: `已保存为 v${result.value.version.version}，未替换镜头继续引用原版本`,
  })
}

export async function saveReplicaShot(runtime: ReplicaRuntime, index: number): Promise<void> {
  const currentDetail = runtime.detailRef.current
  const shot = runtime.draftShotsRef.current.find((item) => item.index === index)
  const scope = runtime.scopeRef.current
  if (!currentDetail || !shot || !isWritableIdle(runtime, scope) || runtime.soundRef.current.dirty) {
    return
  }
  if (!runtime.beginBusy(`save-${index}`)) return
  runtime.mutationEpochRef.current += 1
  runtime.setStatus({ state: 'loading', message: `正在保存第 ${index + 1} 镜修改并生成新版本…` })
  try {
    const result = await submitSaveShot(scope.workspaceId, scope.projectId, currentDetail, shot)
    applySaveShotResult(runtime, scope, index, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(`save-${index}`)
  }
}

function applyReplaceShotResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  index: number,
  result: Awaited<ReturnType<typeof submitReplaceShotFile>>,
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
    message: `第 ${index + 1} 镜已替换并保存为 v${result.value.version.version}，其他镜头保持原版本`,
  })
}

export async function replaceReplicaShot(runtime: ReplicaRuntime, index: number, file: File): Promise<void> {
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
  if (!runtime.beginBusy(`upload-${index}`)) return
  runtime.mutationEpochRef.current += 1
  runtime.setStatus({ state: 'loading', message: `正在上传第 ${index + 1} 镜替换素材…` })
  try {
    const result = await submitReplaceShotFile(scope.workspaceId, scope.projectId, currentDetail, index, file)
    applyReplaceShotResult(runtime, scope, index, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(`upload-${index}`)
  }
}

function applyReviewShotResult(
  runtime: ReplicaRuntime,
  scope: ReplicaScope,
  index: number,
  result: Awaited<ReturnType<typeof submitReviewShot>>,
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
    message: `第 ${index + 1} 镜复核已记录（v${result.value.version.version}）`,
  })
}

export async function reviewReplicaShot(
  runtime: ReplicaRuntime,
  index: number,
  nextStatus: 'pending' | 'approved' | 'flagged',
  note: string,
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
  if (!runtime.beginBusy(`review-${index}`)) return
  runtime.mutationEpochRef.current += 1
  try {
    const result = await submitReviewShot({
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      detail: currentDetail,
      index,
      nextStatus,
      note,
    })
    applyReviewShotResult(runtime, scope, index, result)
  } catch (error) {
    if (runtime.isCurrent(scope)) runtime.reportFailure(unexpectedFailure('', error), scope)
  } finally {
    runtime.endBusy(`review-${index}`)
  }
}
