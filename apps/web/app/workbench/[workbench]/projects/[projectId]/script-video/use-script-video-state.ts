'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  initialScriptVideoState,
  scriptVideoErrorCode,
  scriptVideoErrorMessage,
  type ScriptVideoOperationContext,
  type ScriptVideoOperationInput,
  type ScriptVideoOperationOutcome,
  type ScriptVideoPatch,
  type ScriptVideoState,
  type ScriptVideoStateController,
} from './use-script-video-state-model.ts'
import {
  useScriptVideoCopySelection,
  useScriptVideoDraftSetters,
  useScriptVideoExampleSelection,
  useScriptVideoLoad,
  useScriptVideoRefresh,
} from './use-script-video-state-actions.ts'
import { useScriptVideoRequestScope, type ScriptVideoRequestScope } from './use-script-video-request-scope.ts'

type ScriptVideoCommit = (
  scope: number,
  changes: Partial<ScriptVideoState> | ((previous: ScriptVideoState) => ScriptVideoState),
) => boolean

function useScriptVideoStore(requests: ScriptVideoRequestScope) {
  const [state, setState] = useState<ScriptVideoState>(initialScriptVideoState)
  const stateRef = useRef(state)

  const commit = useCallback<ScriptVideoCommit>(
    (scope, changes) => {
      if (!requests.isScopeCurrent(scope)) return false
      const previous = stateRef.current
      const next = typeof changes === 'function' ? changes(previous) : { ...previous, ...changes }
      if (next === previous) return false
      stateRef.current = next
      setState(next)
      return true
    },
    [requests],
  )

  const patch = useCallback<ScriptVideoPatch>(
    (changes) => {
      commit(requests.currentScope(), changes)
    },
    [commit, requests],
  )

  const read = useCallback(() => stateRef.current, [])
  return { state, stateRef, commit, patch, read }
}

async function runScriptVideoOperation<T>(
  requests: ScriptVideoRequestScope,
  commit: ScriptVideoCommit,
  read: () => ScriptVideoState,
  input: ScriptVideoOperationInput<T>,
): Promise<ScriptVideoOperationOutcome<T>> {
  const token = requests.beginOperation(input.label)
  if (!token) return { ok: false, code: '', message: '', current: false }
  const scope = token.scope
  commit(scope, {
    busy: input.label,
    error: null,
    errorCode: null,
    notice: null,
    actionStatus: { state: 'running', code: '', label: input.label },
  })
  const isActive = () => requests.isOperationActive(token)
  const operation: ScriptVideoOperationContext = {
    isActive,
    patch: (changes) => {
      if (isActive()) commit(scope, changes)
    },
    read,
  }
  try {
    const result = await input.task(operation)
    if (!isActive()) {
      return { ok: true, value: result.value, notice: result.notice, current: false }
    }
    operation.patch({
      busy: null,
      notice: result.notice,
      actionStatus: { state: 'succeeded', code: '', label: input.label },
    })
    return { ok: true, value: result.value, notice: result.notice, current: true }
  } catch (cause) {
    const code = scriptVideoErrorCode(cause)
    const message = scriptVideoErrorMessage(cause, input.fallback)
    if (isActive()) {
      operation.patch({
        busy: null,
        error: message,
        errorCode: code,
        actionStatus: { state: 'failed', code, label: input.label },
      })
    }
    return { ok: false, code, message, current: isActive() }
  } finally {
    requests.finishOperation(token)
  }
}

function useScriptVideoRunner(
  requests: ScriptVideoRequestScope,
  commit: ScriptVideoCommit,
  read: () => ScriptVideoState,
) {
  return useCallback(
    <T>(input: ScriptVideoOperationInput<T>) => runScriptVideoOperation(requests, commit, read, input),
    [commit, read, requests],
  )
}

export function useScriptVideoState(base: string): ScriptVideoStateController {
  const requests = useScriptVideoRequestScope(base)
  const { state, stateRef, commit, patch, read } = useScriptVideoStore(requests)
  const run = useScriptVideoRunner(requests, commit, read)
  const load = useScriptVideoLoad(base, requests, commit, stateRef)
  const selectExample = useScriptVideoExampleSelection(base, requests, commit, stateRef)
  const selectCopy = useScriptVideoCopySelection(base, requests, commit, stateRef)
  const refreshCopy = useScriptVideoRefresh(base, requests, commit, stateRef)
  const draftSetters = useScriptVideoDraftSetters(patch)

  useEffect(() => {
    if (requests.isScopeCurrent(requests.currentScope())) void load()
  }, [load, requests])

  return {
    state,
    patch,
    base,
    read,
    currentScope: () => requests.currentScope(),
    isScopeCurrent: (scope) => requests.isScopeCurrent(scope),
    run,
    load,
    selectExample,
    selectCopy,
    refreshCopy,
    ...draftSetters,
  }
}
