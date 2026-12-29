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
  resetDraftRuntime,
  type NarrationDraftController,
  type NarrationDraftOptions,
} from './narration-draft-runtime.ts'

export type { NarrationDraftController, NarrationDraftOptions } from './narration-draft-runtime.ts'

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

export function useNarrationDraft(options: NarrationDraftOptions): NarrationDraftController {
  const latest = useRef(options)
  latest.current = options
  const runtime = useDraftRuntime()
  const [status, setStatus] = useState<NarrationDraftState>('idle')
  const [conflict, setConflict] = useState(false)
  const [dirtyTick, setDirtyTick] = useState(0)

  useEffect(() => {
    if (dirtyTick === 0) return
    persistDirtyDraft(runtime, latest, setStatus)
  }, [dirtyTick, runtime])

  useEffect(() => {
    const restored = runtime.restoredPrompts
    if (restored && latest.current.promptsState.prompts?.task.id === restored.taskId) {
      runtime.restoredPrompts = null
    }
  }, [options.promptsState.prompts, runtime])

  const openTask = useCallback(
    async (taskId: string): Promise<void> => {
      await openTaskDraft(runtime, latest, taskId, setStatus, setConflict)
    },
    [runtime],
  )

  const markDirty = useCallback(() => {
    setDirtyTick((tick) => tick + 1)
  }, [])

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

  return {
    status,
    conflict,
    openTask,
    markDirty,
    afterExplicitSave,
    restoreConflict,
    discardConflict,
    reset,
    flush,
    hasDraft,
  }
}
