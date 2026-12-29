'use client'

import { useEffect, useState } from 'react'
import { createFrame, reconcileFrame } from '../../../lib/remake-client.ts'
import { actionFailure, frameActionStatus } from './remake-workspace-model.ts'
import {
  createRequestKeyVault,
  isWriteDenied,
  requestFingerprint,
  unexpectedFailure,
  type RequestKeyVault,
} from './remake-request-control.ts'
import type { RemakeScope, RemakeWorkspaceBindings } from './use-remake-state.ts'

function extractInput(timeSeconds: string, requestKey: string): { timeSeconds: string; requestKey?: string } {
  const trimmedTime = timeSeconds.trim()
  const trimmedKey = requestKey.trim()
  if (trimmedKey.length > 0) return { timeSeconds: trimmedTime, requestKey: trimmedKey }
  return { timeSeconds: trimmedTime }
}

function beginFrameRequest(
  bindings: RemakeWorkspaceBindings,
  kind: 'extract' | 'reconcile',
): RemakeScope | null {
  const state = bindings.state
  if (
    !bindings.canWriteNow() ||
    state.busyRef.current !== null ||
    !state.projectId ||
    !state.selectedReferenceId ||
    !bindings.isScopeCurrent(bindings.scope) ||
    !state.beginBusy(kind)
  ) {
    return null
  }
  return { ...bindings.scope }
}

function applyExtractResult(
  bindings: RemakeWorkspaceBindings,
  scope: RemakeScope,
  result: Awaited<ReturnType<typeof createFrame>>,
  vault: RequestKeyVault,
  fingerprint: string,
): boolean {
  const state = bindings.state
  if (!bindings.isScopeCurrent(scope)) return false
  if (!result.ok) {
    if (result.error.status > 0) vault.release(fingerprint)
    if (isWriteDenied(result.error)) bindings.lockWrite()
    state.setActionStatus(actionFailure('取帧未生成依据：', result.error))
    return false
  }
  vault.release(fingerprint)
  if (!bindings.canWriteNow()) return false
  const frame = result.value
  state.setFrames((current) => [frame, ...current.filter((item) => item.id !== frame.id)])
  state.setSelectedFrameId(frame.id)
  state.setActionStatus(
    frameActionStatus(frame, `取帧任务已提交，等待完成后刷新状态（${frame.executionId ?? frame.taskId}）`),
  )
  return true
}

async function extractFrame(
  bindings: RemakeWorkspaceBindings,
  timeSeconds: string,
  requestKey: string,
  vault: RequestKeyVault,
): Promise<boolean> {
  const state = bindings.state
  if (timeSeconds.trim().length === 0) return false
  const scope = beginFrameRequest(bindings, 'extract')
  if (!scope) return false
  state.setActionStatus({ state: 'loading', message: '正在提交取帧请求…' })
  const input = extractInput(timeSeconds, requestKey)
  const fingerprint = requestFingerprint({
    action: 'create-frame',
    workspaceId: scope.workspaceId,
    projectId: scope.projectId,
    referenceId: scope.referenceId,
    timeSeconds: input.timeSeconds,
    userRequestKey: input.requestKey ?? '',
  })
  const effectiveRequestKey = input.requestKey ?? vault.acquire('frame', fingerprint)
  try {
    const result = await createFrame(bindings.workspaceId, scope.projectId, scope.referenceId!, {
      ...input,
      requestKey: effectiveRequestKey,
    })
    return applyExtractResult(bindings, scope, result, vault, fingerprint)
  } catch (error) {
    if (bindings.isScopeCurrent(scope)) {
      state.setActionStatus(actionFailure('取帧未生成依据：', unexpectedFailure('', error)))
    }
    return false
  } finally {
    state.endBusy()
  }
}

function applyReconcileResult(
  bindings: RemakeWorkspaceBindings,
  scope: RemakeScope,
  result: Awaited<ReturnType<typeof reconcileFrame>>,
): void {
  const state = bindings.state
  if (!bindings.isScopeCurrent(scope)) return
  if (!result.ok) {
    if (isWriteDenied(result.error)) bindings.lockWrite()
    state.setActionStatus(actionFailure('刷新取帧状态失败：', result.error))
    return
  }
  if (!bindings.canWriteNow()) return
  const frame = result.value
  state.setFrames((current) => current.map((item) => (item.id === frame.id ? frame : item)))
  state.setSelectedFrameId(frame.id)
  state.setActionStatus(frameActionStatus(frame, '取帧仍在处理中，请稍后再次刷新状态'))
}

async function reconcileFrameStatus(bindings: RemakeWorkspaceBindings, frameId: string): Promise<void> {
  const state = bindings.state
  const scope = beginFrameRequest(bindings, 'reconcile')
  if (!scope) return
  state.setActionStatus({ state: 'loading', message: '正在刷新取帧状态…' })
  try {
    const result = await reconcileFrame(bindings.workspaceId, scope.projectId, scope.referenceId!, frameId)
    applyReconcileResult(bindings, scope, result)
  } catch (error) {
    if (bindings.isScopeCurrent(scope)) {
      state.setActionStatus(actionFailure('刷新取帧状态失败：', unexpectedFailure('', error)))
    }
  } finally {
    state.endBusy()
  }
}

export function useRemakeFrameActions(bindings: RemakeWorkspaceBindings) {
  const [vault] = useState(createRequestKeyVault)
  useEffect(() => () => vault.clear(), [vault])
  const handleExtract = (timeSeconds: string, requestKey: string) =>
    extractFrame(bindings, timeSeconds, requestKey, vault)
  const handleReconcile = (frameId: string) => reconcileFrameStatus(bindings, frameId)
  return { handleExtract, handleReconcile }
}
