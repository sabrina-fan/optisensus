'use client'

import {
  addProjectHistoryReference,
  createProjectHistoryAccess,
  historyErrorText,
  recycleProjectHistory,
  releaseProjectHistoryReference,
  restoreProjectHistory,
} from '../../../../../../lib/project-history-client.ts'
import {
  historyAccessAfterMutation,
  historyAccessSummary,
} from '../../../../../../lib/project-history-model.ts'
import type { ProjectHistoryEntry } from '../../../../../../lib/project-history-types.ts'
import type { HistoryActionGate } from './history-action-gate.ts'
import {
  beginAction,
  deletedNotice,
  restoreSummaryOf,
  type HistoryQuery,
  type HistoryState,
} from './history-workspace-state.ts'

export function useHistoryAccess(base: string, state: HistoryState, gate: HistoryActionGate) {
  const createAccess = async (historyId: string, purpose: 'preview' | 'download'): Promise<void> => {
    const entry = state.list?.entries.find((item) => item.historyId === historyId)
    if (!entry || entry.deleted || entry.purged) return
    const lease = beginAction(gate, state, `access:${purpose}:${historyId}`)
    if (!lease) return
    try {
      const access = await createProjectHistoryAccess(base, historyId, { purpose })
      if (!gate.isCurrent(lease)) return
      state.setAccessByHistory((current) => ({
        ...current,
        [historyId]: { ...access, historyUpdatedAt: entry.updatedAt },
      }))
      state.setNotice(historyAccessSummary(access))
    } catch (cause) {
      if (gate.isCurrent(lease)) {
        state.setError(historyErrorText(cause, '访问链接生成失败'))
      }
    } finally {
      if (gate.isCurrent(lease)) {
        state.setBusy(null)
        gate.finish(lease)
      }
    }
  }
  return { createAccess }
}

export function useHistoryReferences(
  base: string,
  state: HistoryState,
  loadList: (target: HistoryQuery) => Promise<void>,
  refreshSelected: (historyId: string) => Promise<void>,
  gate: HistoryActionGate,
) {
  const addReference = async (historyId: string): Promise<void> => {
    const lease = beginAction(gate, state, `reference:${historyId}`)
    if (!lease) return
    try {
      const outcome = await addProjectHistoryReference(base, historyId)
      if (!gate.isCurrent(lease)) return
      await loadList(state.query)
      if (!gate.isCurrent(lease)) return
      await refreshSelected(historyId)
      if (!gate.isCurrent(lease)) return
      state.setNotice(
        outcome.created
          ? `已设为参考并占用对象持有（当前 ${outcome.activeReferenceCount} 个有效引用）。`
          : `已复用现有参考引用（当前 ${outcome.activeReferenceCount} 个有效引用），不会重复持有。`,
      )
    } catch (cause) {
      if (gate.isCurrent(lease)) state.setError(historyErrorText(cause, '添加参考失败'))
    } finally {
      if (gate.isCurrent(lease)) {
        state.setBusy(null)
        gate.finish(lease)
      }
    }
  }
  const releaseReference = async (historyId: string, referenceId: string): Promise<void> => {
    const lease = beginAction(gate, state, `release:${referenceId}`)
    if (!lease) return
    try {
      const outcome = await releaseProjectHistoryReference(base, historyId, referenceId)
      if (!gate.isCurrent(lease)) return
      await loadList(state.query)
      if (!gate.isCurrent(lease)) return
      await refreshSelected(historyId)
      if (!gate.isCurrent(lease)) return
      state.setNotice(`已释放参考引用（当前 ${outcome.activeReferenceCount} 个有效引用）。`)
    } catch (cause) {
      if (gate.isCurrent(lease)) state.setError(historyErrorText(cause, '释放参考失败'))
    } finally {
      if (gate.isCurrent(lease)) {
        state.setBusy(null)
        gate.finish(lease)
      }
    }
  }
  return { addReference, releaseReference }
}

export function useHistoryRecycle(
  base: string,
  clearSelection: () => void,
  state: HistoryState,
  loadList: (target: HistoryQuery) => Promise<void>,
  gate: HistoryActionGate,
) {
  const requestDelete = (entry: ProjectHistoryEntry): void => {
    state.setError(null)
    state.setNotice(null)
    state.setDeleteTarget(entry)
  }
  const cancelDelete = (): void => {
    state.setDeleteTarget(null)
  }
  const confirmDelete = async (): Promise<void> => {
    if (!state.deleteTarget) return
    const historyId = state.deleteTarget.historyId
    const lease = beginAction(gate, state, `delete:${historyId}`)
    if (!lease) return
    try {
      const outcome = await recycleProjectHistory(base, historyId, true)
      if (!gate.isCurrent(lease)) return
      state.setDeleteTarget(null)
      state.setRestoreSummary(null)
      state.setAccessByHistory((current) => historyAccessAfterMutation(current, historyId))
      if (state.selectedId === historyId) clearSelection()
      await loadList(state.query)
      if (!gate.isCurrent(lease)) return
      state.setNotice(deletedNotice(outcome.recycle.expiresAt))
    } catch (cause) {
      if (gate.isCurrent(lease)) state.setError(historyErrorText(cause, '移入回收区失败'))
    } finally {
      if (gate.isCurrent(lease)) {
        state.setBusy(null)
        gate.finish(lease)
      }
    }
  }
  return { requestDelete, cancelDelete, confirmDelete }
}

export function useHistoryRestore(
  base: string,
  clearSelection: () => void,
  state: HistoryState,
  loadList: (target: HistoryQuery) => Promise<void>,
  gate: HistoryActionGate,
) {
  const restore = async (historyId: string): Promise<void> => {
    const lease = beginAction(gate, state, `restore:${historyId}`)
    if (!lease) return
    state.setRestoreSummary(null)
    try {
      const outcome = await restoreProjectHistory(base, historyId)
      if (!gate.isCurrent(lease)) return
      state.setRestoreSummary(restoreSummaryOf(historyId, outcome.digestVerification))
      if (outcome.restored)
        state.setAccessByHistory((current) => historyAccessAfterMutation(current, historyId))
      if (state.selectedId === historyId) clearSelection()
      await loadList(state.query)
      if (!gate.isCurrent(lease)) return
      state.setNotice(
        outcome.restored
          ? '已从回收区恢复该历史成片，原访问链接保持撤销，请重新获取。'
          : '该历史成片未被删除，无需恢复。',
      )
    } catch (cause) {
      if (gate.isCurrent(lease)) state.setError(historyErrorText(cause, '恢复历史版本失败'))
    } finally {
      if (gate.isCurrent(lease)) {
        state.setBusy(null)
        gate.finish(lease)
      }
    }
  }
  return { restore }
}
