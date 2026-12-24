'use client'

import { createFrame, reconcileFrame } from '../../../lib/remake-client.ts'
import { actionFailure, frameActionStatus } from './remake-workspace-model.ts'
import type { RemakeWorkspaceBindings } from './use-remake-state.ts'

function extractInput(timeSeconds: string, requestKey: string): { timeSeconds: string; requestKey?: string } {
  const trimmedTime = timeSeconds.trim()
  const trimmedKey = requestKey.trim()
  if (trimmedKey.length > 0) return { timeSeconds: trimmedTime, requestKey: trimmedKey }
  return { timeSeconds: trimmedTime }
}

async function extractFrame(
  bindings: RemakeWorkspaceBindings,
  timeSeconds: string,
  requestKey: string,
): Promise<boolean> {
  const state = bindings.state
  const trimmedTime = timeSeconds.trim()
  if (
    !bindings.canWrite ||
    state.busy !== null ||
    !state.projectId ||
    !state.selectedReferenceId ||
    trimmedTime.length === 0
  ) {
    return false
  }
  const activeProjectId = state.projectId
  const activeReferenceId = state.selectedReferenceId
  state.setBusy('extract')
  state.setActionStatus({ state: 'loading', message: '正在提交取帧请求…' })
  try {
    const input = extractInput(timeSeconds, requestKey)
    const result = await createFrame(bindings.workspaceId, activeProjectId, activeReferenceId, input)
    if (!result.ok) {
      state.setActionStatus(actionFailure('取帧未生成依据：', result.error))
      return false
    }
    const frame = result.value
    state.setFrames((current) => [frame, ...current.filter((item) => item.id !== frame.id)])
    state.setSelectedFrameId(frame.id)
    state.setActionStatus(
      frameActionStatus(frame, `取帧任务已提交，等待完成后刷新状态（${frame.executionId ?? frame.taskId}）`),
    )
    return true
  } finally {
    state.setBusy(null)
  }
}

async function reconcileFrameStatus(bindings: RemakeWorkspaceBindings, frameId: string): Promise<void> {
  const state = bindings.state
  if (!bindings.canWrite || state.busy !== null || !state.projectId || !state.selectedReferenceId) {
    return
  }
  const activeProjectId = state.projectId
  const activeReferenceId = state.selectedReferenceId
  state.setBusy('reconcile')
  state.setActionStatus({ state: 'loading', message: '正在刷新取帧状态…' })
  try {
    const result = await reconcileFrame(bindings.workspaceId, activeProjectId, activeReferenceId, frameId)
    if (!result.ok) {
      state.setActionStatus(actionFailure('刷新取帧状态失败：', result.error))
      return
    }
    const frame = result.value
    state.setFrames((current) => current.map((item) => (item.id === frame.id ? frame : item)))
    state.setSelectedFrameId(frame.id)
    state.setActionStatus(frameActionStatus(frame, '取帧仍在处理中，请稍后再次刷新状态'))
  } finally {
    state.setBusy(null)
  }
}

export function useRemakeFrameActions(bindings: RemakeWorkspaceBindings) {
  const handleExtract = (timeSeconds: string, requestKey: string) =>
    extractFrame(bindings, timeSeconds, requestKey)
  const handleReconcile = (frameId: string) => reconcileFrameStatus(bindings, frameId)
  return { handleExtract, handleReconcile }
}
