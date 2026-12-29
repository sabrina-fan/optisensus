import { useCallback, useEffect, useRef, useState } from 'react'
import {
  useClientActionLifecycle,
  type ClientActionController,
} from '../../../../../../lib/client-action-lifecycle.ts'
import {
  WorkflowClientError,
  advanceWorkflowRun,
  createWorkflow,
  createWorkflowRun,
  decideWorkflowStep,
  fetchWorkflowRuns,
  fetchWorkflowSample,
  resumeWorkflowRun,
} from '../../../../../../lib/workflow-client.ts'
import {
  cyclicDefinition,
  type WorkflowRejection,
  type WorkflowRun,
  type WorkflowSample,
  type WorkflowStep,
} from '../../../../../../lib/workflow-types.ts'

export type WorkflowActivity =
  | 'loading'
  | 'start'
  | 'cycle'
  | 'missing'
  | 'refresh'
  | 'resume'
  | `decide-${string}-approve`
  | `decide-${string}-reject`

export type WorkflowFailure =
  | { readonly kind: 'rejection'; readonly rejection: WorkflowRejection }
  | { readonly kind: 'request'; readonly message: string; readonly denied: boolean }

type WorkflowLifecycle = ClientActionController<WorkflowActivity, WorkflowFailure>

type WorkspaceData = {
  sample: WorkflowSample | null
  runs: WorkflowRun[]
  activeRunId: string | null
  sampleWorkflowId: string | null
  loaded: boolean
}

type WorkspaceStore = {
  readonly data: WorkspaceData
  readonly dataRef: { current: WorkspaceData }
  readonly selectionRevision: { current: number }
  readonly commitData: (update: (current: WorkspaceData) => WorkspaceData) => void
  readonly commitRun: (run: WorkflowRun, activate: boolean) => void
  readonly applyFailure: (failure: WorkflowFailure) => void
}

type CommandContext = {
  readonly base: string
  readonly lifecycle: WorkflowLifecycle
  readonly store: WorkspaceStore
}

function initialWorkspaceData(): WorkspaceData {
  return {
    sample: null,
    runs: [],
    activeRunId: null,
    sampleWorkflowId: null,
    loaded: false,
  }
}

function rejectionOf(error: unknown): WorkflowRejection | null {
  if (!(error instanceof WorkflowClientError)) return null
  if (error.code === 'WORKFLOW_CYCLE') {
    return { title: '循环依赖被拒绝', code: error.code, message: error.message }
  }
  if (error.code === 'WORKFLOW_INPUT_MISSING') {
    return { title: '缺少必需输入被拒绝', code: error.code, message: error.message }
  }
  return null
}

function errorMessageOf(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message
  return '工作流请求失败，请稍后重试'
}

function failureOf(error: unknown): WorkflowFailure {
  const rejection = rejectionOf(error)
  if (rejection) return { kind: 'rejection', rejection }
  const denied = error instanceof WorkflowClientError && (error.status === 401 || error.status === 403)
  return { kind: 'request', message: errorMessageOf(error), denied }
}

function upsertRun(runs: WorkflowRun[], next: WorkflowRun): WorkflowRun[] {
  return runs.some((run) => run.runId === next.runId)
    ? runs.map((run) => (run.runId === next.runId ? next : run))
    : [next, ...runs]
}

function activeRunOf(runs: WorkflowRun[], activeRunId: string | null): WorkflowRun | null {
  return runs.find((run) => run.runId === activeRunId) ?? runs[0] ?? null
}

function assertCurrent(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason
}

function useWorkspaceStore(): WorkspaceStore {
  const [data, setData] = useState<WorkspaceData>(initialWorkspaceData)
  const dataRef = useRef(data)
  const selectionRevision = useRef(0)
  const commitData = useCallback((update: (current: WorkspaceData) => WorkspaceData) => {
    const next = update(dataRef.current)
    dataRef.current = next
    setData(next)
  }, [])
  const commitRun = useCallback(
    (run: WorkflowRun, activate: boolean) => {
      commitData((current) => ({
        ...current,
        runs: upsertRun(current.runs, run),
        activeRunId: activate ? run.runId : current.activeRunId,
      }))
    },
    [commitData],
  )
  const applyFailure = useCallback(
    (failure: WorkflowFailure) => {
      commitData((current) =>
        failure.kind === 'request' && failure.denied
          ? { ...initialWorkspaceData(), loaded: true }
          : { ...current, loaded: true },
      )
    },
    [commitData],
  )
  return { data, dataRef, selectionRevision, commitData, commitRun, applyFailure }
}

function useWorkspaceLoad(base: string, lifecycle: WorkflowLifecycle, store: WorkspaceStore): () => void {
  const { restart } = lifecycle
  const { applyFailure, commitData } = store
  const loadWorkspace = useCallback(() => {
    void restart({
      activity: 'loading',
      execute: async (signal) => {
        const [sample, runs] = await Promise.all([fetchWorkflowSample(base), fetchWorkflowRuns(base)])
        assertCurrent(signal)
        return { sample, runs }
      },
      onSuccess: ({ sample, runs }) => {
        commitData((current) => ({
          ...current,
          sample,
          runs,
          activeRunId: activeRunOf(runs, current.activeRunId)?.runId ?? null,
          loaded: true,
        }))
      },
      onFailure: applyFailure,
      failureOf,
    })
  }, [applyFailure, base, commitData, restart])
  useEffect(() => {
    loadWorkspace()
  }, [loadWorkspace])
  return loadWorkspace
}

function createRunOnActive(
  lifecycle: WorkflowLifecycle,
  store: WorkspaceStore,
): (activity: WorkflowActivity, work: (runId: string, signal: AbortSignal) => Promise<WorkflowRun>) => void {
  return (activity, work) => {
    const run = activeRunOf(store.dataRef.current.runs, store.dataRef.current.activeRunId)
    if (!run) return
    void lifecycle.run({
      activity,
      execute: async (signal) => {
        const updated = await work(run.runId, signal)
        assertCurrent(signal)
        return updated
      },
      onSuccess: (updated) => store.commitRun(updated, false),
      onFailure: store.applyFailure,
      failureOf,
    })
  }
}

function createStartRun({ base, lifecycle, store }: CommandContext): () => void {
  return () => {
    const sample = store.dataRef.current.sample
    if (!sample) return
    const selectionAtStart = store.selectionRevision.current
    void lifecycle.run({
      activity: 'start',
      execute: async (signal) => {
        const created = await createWorkflow(base, sample.name, sample.definition)
        assertCurrent(signal)
        store.commitData((current) => ({ ...current, sampleWorkflowId: created.workflowId }))
        assertCurrent(signal)
        return createWorkflowRun(base, created.workflowId, sample.inputs)
      },
      onSuccess: (run) => {
        store.commitRun(run, store.selectionRevision.current === selectionAtStart)
      },
      onFailure: store.applyFailure,
      failureOf,
    })
  }
}

function createCycleCheck({ base, lifecycle, store }: CommandContext): () => void {
  return () => {
    const sample = store.dataRef.current.sample
    if (!sample) return
    void lifecycle.run({
      activity: 'cycle',
      execute: async (signal) => {
        const created = await createWorkflow(
          base,
          `${sample.name}-cycle`,
          cyclicDefinition(sample.definition),
        )
        assertCurrent(signal)
        return createWorkflowRun(base, created.workflowId, sample.inputs)
      },
      onFailure: store.applyFailure,
      failureOf,
    })
  }
}

function createMissingCheck({ base, lifecycle, store }: CommandContext): () => void {
  return () => {
    const sample = store.dataRef.current.sample
    if (!sample) return
    void lifecycle.run({
      activity: 'missing',
      execute: async (signal) => {
        let workflowId = store.dataRef.current.sampleWorkflowId
        if (!workflowId) {
          const created = await createWorkflow(base, `${sample.name}-input`, sample.definition)
          assertCurrent(signal)
          workflowId = created.workflowId
          store.commitData((current) => ({ ...current, sampleWorkflowId: workflowId }))
          assertCurrent(signal)
        }
        return createWorkflowRun(base, workflowId, {})
      },
      onFailure: store.applyFailure,
      failureOf,
    })
  }
}

export function useWorkflowWorkspace(base: string) {
  const lifecycle: WorkflowLifecycle = useClientActionLifecycle<string, WorkflowActivity, WorkflowFailure>(
    base,
  )
  const store = useWorkspaceStore()
  const loadWorkspace = useWorkspaceLoad(base, lifecycle, store)
  const context = { base, lifecycle, store }
  const runOnActive = createRunOnActive(lifecycle, store)
  const { commitData, commitRun, selectionRevision } = store

  const trackRun = useCallback(
    (run: WorkflowRun) => {
      selectionRevision.current += 1
      commitRun(run, true)
    },
    [commitRun, selectionRevision],
  )

  const selectRun = (runId: string) => {
    selectionRevision.current += 1
    commitData((current) => ({ ...current, activeRunId: runId }))
    document.getElementById('workflow-current')?.focus()
  }

  const loading = !store.data.loaded || lifecycle.activity === 'loading'
  const busy = loading ? 'loading' : lifecycle.activity

  return {
    sample: store.data.sample,
    runs: store.data.runs,
    activeRun: activeRunOf(store.data.runs, store.data.activeRunId),
    busy,
    loading,
    failure: lifecycle.error,
    retry: loadWorkspace,
    trackRun,
    selectRun,
    startRun: createStartRun(context),
    cycleCheck: createCycleCheck(context),
    missingCheck: createMissingCheck(context),
    refreshRun: () => runOnActive('refresh', (runId) => advanceWorkflowRun(base, runId)),
    resumeRun: () => runOnActive('resume', (runId) => resumeWorkflowRun(base, runId)),
    decide: (step: WorkflowStep, decision: 'approve' | 'reject') =>
      runOnActive(`decide-${step.stepId}-${decision}`, (runId) =>
        decideWorkflowStep(base, runId, step.stepId, decision),
      ),
  }
}
