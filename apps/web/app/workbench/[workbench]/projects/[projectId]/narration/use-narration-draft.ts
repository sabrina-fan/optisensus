'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { NarrationDraftState } from '../../../../../../lib/narration-draft-types.ts'
import {
  afterExplicitSaveDraft,
  discardConflictDraft,
  openTaskDraft,
  restoreConflictDraft,
} from './narration-draft-task-ops.ts'
import {
  cancelDraftTimer,
  createDraftRuntime,
  flushPendingDraft,
  hasDraftRuntime,
  persistDirtyDraft,
  pendingPrompts,
  resetDraftRuntime,
  type DraftRuntime,
  type DraftOptionsRef,
  type DraftStatusSetter,
  type NarrationDraftController as DraftController,
  type NarrationDraftOptions,
} from './narration-draft-runtime.ts'

export type { NarrationDraftOptions } from './narration-draft-runtime.ts'

export type NarrationDraftController = DraftController & { restoringPrompts: boolean }

function useDraftRuntime() {
  const [runtime] = useState(createDraftRuntime)
  useEffect(
    () => () => {
      runtime.openSeq++
      cancelDraftTimer(runtime)
    },
    [runtime],
  )
  return runtime
}

function useDirtyDraft(runtime: DraftRuntime, latest: DraftOptionsRef, setStatus: DraftStatusSetter) {
  const [dirtyTick, setDirtyTick] = useState(0)

  useEffect(() => {
    if (dirtyTick === 0) return
    persistDirtyDraft(runtime, latest, setStatus)
  }, [dirtyTick, latest, runtime, setStatus])

  const loaded = latest.current.promptsState.prompts
  useEffect(() => {
    if (pendingPrompts(runtime, loaded?.task ?? null)) runtime.restoredPrompts = null
  }, [loaded, runtime])

  return useCallback<NarrationDraftController['markDirty']>(
    (restored) => {
      if (restored) runtime.restoredPrompts = restored
      setDirtyTick((tick) => tick + 1)
    },
    [runtime],
  )
}
export function useNarrationDraft(options: NarrationDraftOptions): NarrationDraftController {
  const latest = useRef(options)
  latest.current = options
  const runtime = useDraftRuntime()
  const [status, setStatus] = useState<NarrationDraftState>('idle')
  const [conflict, setConflict] = useState(false)
  const markDirty = useDirtyDraft(runtime, latest, setStatus)

  const openTask = useCallback(
    async (taskId: string): Promise<void> => {
      await openTaskDraft(runtime, latest, taskId, setStatus, setConflict)
    },
    [runtime],
  )

  const afterExplicitSave = useCallback(
    async (task: Parameters<NarrationDraftController['afterExplicitSave']>[0], hadDraft: boolean) => {
      await afterExplicitSaveDraft(runtime, latest, task, hadDraft, { setStatus, setConflict })
    },
    [runtime],
  )

  const restoreConflict = useCallback(() => {
    restoreConflictDraft(runtime, latest, setStatus, setConflict)
  }, [runtime])

  const discardConflict = useCallback(() => {
    discardConflictDraft(runtime, latest, setStatus, setConflict)
  }, [runtime])

  const reset = useCallback(() => {
    resetDraftRuntime(runtime, setStatus, setConflict)
  }, [runtime])

  const flush = useCallback(async () => {
    await flushPendingDraft(runtime, latest, setStatus)
  }, [runtime])

  const hasDraft = useCallback(() => hasDraftRuntime(runtime), [runtime])

  // 恢复的快照包含自动提示词。只有当前轮次、版本的提示词读回后才能区分手改项。
  const pending = options.promptsState.prompts ? null : pendingPrompts(runtime, options.currentTask)
  return {
    status,
    conflict,
    openTask,
    markDirty,
    restoringPrompts: !!pending && !pending.retry,
    retryPrompts: pending?.retry,
    afterExplicitSave,
    restoreConflict,
    discardConflict,
    reset,
    flush,
    hasDraft,
  }
}
