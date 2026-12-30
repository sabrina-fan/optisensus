'use client'

import { useRouter } from 'next/navigation.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AssetPanelData,
  IntegrationScope,
  TaskSummary,
  UsageSummary,
  VersionView,
} from '../../../lib/integration-types.ts'
import {
  integrationFailure,
  type IntegrationFailure,
  type IntegrationResult,
} from '../../../lib/integration-failure.ts'
import {
  createTask,
  loadUsageSummary,
  newTaskCreateIntent,
  reconcileTask,
  type TaskCreateIntent,
} from '../../../lib/integration-request.ts'
import { intentKeyFor, latestVersion, type IntegrationSelection } from './integration-selection.ts'

type Router = ReturnType<typeof useRouter>
type FailureOutcome = Exclude<IntegrationResult<unknown>, { readonly kind: 'data' }>
type CachedIntent = { key: string; intent: TaskCreateIntent }
type Operation = {
  readonly signal: AbortSignal
  readonly current: () => boolean
  readonly finish: () => void
}
type CommitTask = (task: TaskSummary) => void
type ReadUsage = (taskId: string, signal: AbortSignal, current: () => boolean) => Promise<void>
type HandleFailure = (result: FailureOutcome, current: () => boolean) => void

function useScope(selection: IntegrationSelection): IntegrationScope {
  const workspaceId = selection.workspace.id
  const workbench = selection.workbench.workbench
  const projectId = selection.project.id
  return useMemo(() => ({ workspaceId, workbench, projectId }), [workspaceId, workbench, projectId])
}

function useTaskOperation() {
  const [busy, setBusy] = useState(false)
  const mountedRef = useRef(true)
  const busyRef = useRef(false)
  const controllerRef = useRef<AbortController | undefined>(undefined)
  const epochRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      epochRef.current += 1
      busyRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = undefined
    }
  }, [])

  const begin = useCallback((): Operation | undefined => {
    if (busyRef.current) return undefined
    const controller = new AbortController()
    const epoch = epochRef.current
    busyRef.current = true
    controllerRef.current = controller
    setBusy(true)
    return {
      signal: controller.signal,
      current: () => mountedRef.current && epochRef.current === epoch && !controller.signal.aborted,
      finish: () => {
        if (controllerRef.current === controller) controllerRef.current = undefined
        if (!mountedRef.current || epochRef.current !== epoch) return
        busyRef.current = false
        setBusy(false)
      },
    }
  }, [])

  return { busy, begin }
}

function useTaskStore() {
  const [task, setTask] = useState<TaskSummary | undefined>(undefined)
  const [usage, setUsage] = useState<UsageSummary | undefined>(undefined)
  const [error, setError] = useState<IntegrationFailure | undefined>(undefined)
  const [usageError, setUsageError] = useState<IntegrationFailure | undefined>(undefined)
  const [blocked, setBlocked] = useState<IntegrationFailure | undefined>(undefined)
  const taskRef = useRef<TaskSummary | undefined>(undefined)
  const intentRef = useRef<CachedIntent | undefined>(undefined)

  const clearSensitive = useCallback(() => {
    taskRef.current = undefined
    intentRef.current = undefined
    setTask(undefined)
    setUsage(undefined)
    setError(undefined)
    setUsageError(undefined)
  }, [])

  const blockAccess = useCallback(
    (failure: IntegrationFailure) => {
      clearSensitive()
      setBlocked(failure)
    },
    [clearSensitive],
  )

  const clearBlocked = useCallback(() => setBlocked(undefined), [])
  const clearIntent = useCallback(() => {
    intentRef.current = undefined
  }, [])

  const commitTask = useCallback((next: TaskSummary) => {
    const previousId = taskRef.current?.id
    taskRef.current = next
    setTask(next)
    if (previousId !== next.id) {
      setUsage(undefined)
      setUsageError(undefined)
    }
  }, [])

  return {
    task,
    usage,
    error,
    usageError,
    blocked,
    taskRef,
    intentRef,
    clearSensitive,
    blockAccess,
    clearBlocked,
    clearIntent,
    commitTask,
    setError,
    setUsage,
    setUsageError,
    setBlocked,
  }
}

function useRedirectHandler(
  clearSensitive: () => void,
  setBlocked: (value: IntegrationFailure | undefined) => void,
  router: Router,
) {
  return useCallback(
    (to: '/login' | '/change-password') => {
      clearSensitive()
      setBlocked(undefined)
      router.replace(to)
    },
    [clearSensitive, router, setBlocked],
  )
}

function useFailureHandler(
  blockAccess: (failure: IntegrationFailure) => void,
  handleRedirect: (to: '/login' | '/change-password') => void,
  setError: (value: IntegrationFailure | undefined) => void,
): HandleFailure {
  return useCallback(
    (result, current) => {
      if (!current() || result.kind === 'cancelled') return
      if (result.kind === 'redirect') {
        handleRedirect(result.to)
        return
      }
      if (result.error.kind === 'forbidden') blockAccess(result.error)
      else setError(result.error)
    },
    [blockAccess, handleRedirect, setError],
  )
}

function useUsageReader(options: {
  scope: IntegrationScope
  blockAccess: (failure: IntegrationFailure) => void
  handleRedirect: (to: '/login' | '/change-password') => void
  setUsage: (value: UsageSummary) => void
  setUsageError: (value: IntegrationFailure | undefined) => void
}): ReadUsage {
  const { scope, blockAccess, handleRedirect, setUsage, setUsageError } = options
  return useCallback(
    async (taskId, signal, current) => {
      const result = await loadUsageSummary(scope, taskId, signal)
      if (!current() || result.kind === 'cancelled') return
      if (result.kind === 'redirect') {
        handleRedirect(result.to)
        return
      }
      if (result.kind === 'error') {
        if (result.error.kind === 'forbidden') blockAccess(result.error)
        else setUsageError(result.error)
        return
      }
      setUsageError(undefined)
      setUsage(result.data)
    },
    [blockAccess, handleRedirect, scope, setUsage, setUsageError],
  )
}

async function reconcileAndRead(options: {
  scope: IntegrationScope
  taskId: string
  operation: Operation
  commitTask: CommitTask
  handleFailure: HandleFailure
  readUsage: ReadUsage
}) {
  const { scope, taskId, operation, commitTask, handleFailure, readUsage } = options
  const reconciled = await reconcileTask(scope, taskId, operation.signal)
  if (reconciled.kind !== 'data') {
    handleFailure(reconciled, operation.current)
    return
  }
  if (!operation.current()) return
  commitTask(reconciled.data)
  await readUsage(reconciled.data.id, operation.signal, operation.current)
}

async function runCreate(options: {
  scope: IntegrationScope
  assetId: string
  version: VersionView
  intent: TaskCreateIntent
  operation: Operation
  clearIntent: () => void
  commitTask: CommitTask
  handleFailure: HandleFailure
  readUsage: ReadUsage
}) {
  const { scope, assetId, version, intent, operation, clearIntent, commitTask, handleFailure, readUsage } =
    options
  try {
    const created = await createTask(scope, assetId, version, intent, operation.signal)
    if (created.kind !== 'data') {
      handleFailure(created, operation.current)
      return
    }
    if (!operation.current()) return
    clearIntent()
    commitTask(created.data)
    await reconcileAndRead({
      scope,
      taskId: created.data.id,
      operation,
      commitTask,
      handleFailure,
      readUsage,
    })
  } finally {
    operation.finish()
  }
}

async function runReconcile(options: {
  scope: IntegrationScope
  taskId: string
  operation: Operation
  commitTask: CommitTask
  handleFailure: HandleFailure
  readUsage: ReadUsage
}) {
  const { scope, taskId, operation, commitTask, handleFailure, readUsage } = options
  try {
    await reconcileAndRead({ scope, taskId, operation, commitTask, handleFailure, readUsage })
  } finally {
    operation.finish()
  }
}

function useCreateAction(options: {
  scope: IntegrationScope
  begin: () => Operation | undefined
  intentRef: { current: CachedIntent | undefined }
  clearIntent: () => void
  commitTask: CommitTask
  handleFailure: HandleFailure
  readUsage: ReadUsage
  setError: (value: IntegrationFailure | undefined) => void
  setUsageError: (value: IntegrationFailure | undefined) => void
}) {
  const {
    scope,
    begin,
    intentRef,
    clearIntent,
    commitTask,
    handleFailure,
    readUsage,
    setError,
    setUsageError,
  } = options
  return useCallback(
    (detail: AssetPanelData['detail']) => {
      const version = latestVersion(detail)
      if (!detail || !version) {
        setError(integrationFailure('rejected', '缺少可用的合成样片版本'))
        return
      }
      const operation = begin()
      if (!operation) return
      setError(undefined)
      setUsageError(undefined)
      const key = intentKeyFor(scope, detail.asset.id, version.versionId)
      const cached = intentRef.current
      const intent = cached?.key === key ? cached.intent : newTaskCreateIntent()
      intentRef.current = { key, intent }
      void runCreate({
        scope,
        assetId: detail.asset.id,
        version,
        intent,
        operation,
        clearIntent,
        commitTask,
        handleFailure,
        readUsage,
      })
    },
    [begin, clearIntent, commitTask, handleFailure, intentRef, readUsage, scope, setError, setUsageError],
  )
}

function useReconcileAction(options: {
  scope: IntegrationScope
  taskRef: { current: TaskSummary | undefined }
  begin: () => Operation | undefined
  commitTask: CommitTask
  handleFailure: HandleFailure
  readUsage: ReadUsage
  setError: (value: IntegrationFailure | undefined) => void
  setUsageError: (value: IntegrationFailure | undefined) => void
}) {
  const { scope, taskRef, begin, commitTask, handleFailure, readUsage, setError, setUsageError } = options
  return useCallback(() => {
    const currentTask = taskRef.current
    if (!currentTask) return
    const operation = begin()
    if (!operation) return
    setError(undefined)
    setUsageError(undefined)
    void runReconcile({
      scope,
      taskId: currentTask.id,
      operation,
      commitTask,
      handleFailure,
      readUsage,
    })
  }, [begin, commitTask, handleFailure, readUsage, scope, setError, setUsageError, taskRef])
}

export function useTaskFlow(selection: IntegrationSelection, router: Router) {
  const scope = useScope(selection)
  const store = useTaskStore()
  const operation = useTaskOperation()
  const handleRedirect = useRedirectHandler(store.clearSensitive, store.setBlocked, router)
  const readUsage = useUsageReader({
    scope,
    blockAccess: store.blockAccess,
    handleRedirect,
    setUsage: store.setUsage,
    setUsageError: store.setUsageError,
  })
  const handleFailure = useFailureHandler(store.blockAccess, handleRedirect, store.setError)
  const onCreate = useCreateAction({
    scope,
    begin: operation.begin,
    intentRef: store.intentRef,
    clearIntent: store.clearIntent,
    commitTask: store.commitTask,
    handleFailure,
    readUsage,
    setError: store.setError,
    setUsageError: store.setUsageError,
  })
  const onReconcile = useReconcileAction({
    scope,
    taskRef: store.taskRef,
    begin: operation.begin,
    commitTask: store.commitTask,
    handleFailure,
    readUsage,
    setError: store.setError,
    setUsageError: store.setUsageError,
  })
  return {
    scope,
    task: store.task,
    usage: store.usage,
    error: store.error,
    usageError: store.usageError,
    busy: operation.busy,
    blocked: store.blocked,
    blockAccess: store.blockAccess,
    clearBlocked: store.clearBlocked,
    handleRedirect,
    applyUsage: store.setUsage,
    applyUsageError: store.setUsageError,
    onCreate,
    onReconcile,
  }
}
