import { useCallback, useEffect, useRef, useState } from 'react'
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

export type WorkspaceState = {
  sample: WorkflowSample | null
  runs: WorkflowRun[]
  activeRunId: string | null
  sampleWorkflowId: string | null
  loading: boolean
  busy: string | null
  error: string | null
  rejection: WorkflowRejection | null
}

type Patch = (next: Partial<WorkspaceState>) => void
type RunTask = (key: string, task: () => Promise<void>) => Promise<void>
type TrackRun = (run: WorkflowRun) => void

function initialWorkspaceState(): WorkspaceState {
  return {
    sample: null,
    runs: [],
    activeRunId: null,
    sampleWorkflowId: null,
    loading: true,
    busy: null,
    error: null,
    rejection: null,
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

function failureState(error: unknown): Partial<WorkspaceState> {
  const denied = error instanceof WorkflowClientError && [401, 403].includes(error.status)
  return {
    ...(denied ? initialWorkspaceState() : {}),
    loading: false,
    error: errorMessageOf(error),
  }
}

export function upsertRun(runs: WorkflowRun[], next: WorkflowRun): WorkflowRun[] {
  return runs.some((run) => run.runId === next.runId)
    ? runs.map((run) => (run.runId === next.runId ? next : run))
    : [next, ...runs]
}

export function activeRunOf(runs: WorkflowRun[], activeRunId: string | null): WorkflowRun | null {
  return runs.find((run) => run.runId === activeRunId) ?? runs[0] ?? null
}

export function useWorkspaceData(base: string) {
  const [state, setState] = useState<WorkspaceState>(initialWorkspaceState)
  const patch = useCallback((next: Partial<WorkspaceState>) => {
    setState((current) => ({ ...current, ...next }))
  }, [])
  const [request, setRequest] = useState(0)
  function retry() {
    patch({ loading: true, error: null, rejection: null })
    setRequest((n) => n + 1)
  }
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [sample, runs] = await Promise.all([fetchWorkflowSample(base), fetchWorkflowRuns(base)])
        if (!cancelled) {
          setState((current) => ({
            ...current,
            sample,
            runs,
            activeRunId: activeRunOf(runs, current.activeRunId)?.runId ?? null,
            loading: false,
          }))
        }
      } catch (error) {
        if (!cancelled) patch(failureState(error))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [base, patch, request])
  return { state, patch, setState, retry }
}

export function useWorkflowTask(patch: Patch): RunTask {
  const running = useRef(false)
  return useCallback(
    async (key: string, task: () => Promise<void>) => {
      if (running.current) return
      running.current = true
      patch({ busy: key, error: null, rejection: null })
      try {
        await task()
      } catch (caught) {
        const rejected = rejectionOf(caught)
        if (rejected) patch({ rejection: rejected })
        else patch(failureState(caught))
      } finally {
        running.current = false
        patch({ busy: null })
      }
    },
    [patch],
  )
}

type SampleActionOptions = {
  base: string
  sample: WorkflowSample | null
  sampleWorkflowId: string | null
  patch: Patch
  trackRun: TrackRun
  runTask: RunTask
}

export function useSampleActions(options: SampleActionOptions) {
  const { base, sample, sampleWorkflowId, patch, trackRun, runTask } = options
  const startRun = () => {
    if (!sample) return
    void runTask('start', async () => {
      const created = await createWorkflow(base, sample.name, sample.definition)
      patch({ sampleWorkflowId: created.workflowId })
      trackRun(await createWorkflowRun(base, created.workflowId, sample.inputs))
    })
  }
  const cycleCheck = () => {
    if (!sample) return
    void runTask('cycle', async () => {
      const created = await createWorkflow(base, `${sample.name}-cycle`, cyclicDefinition(sample.definition))
      await createWorkflowRun(base, created.workflowId, sample.inputs)
    })
  }
  const missingCheck = () => {
    if (!sample) return
    void runTask('missing', async () => {
      let workflowId = sampleWorkflowId
      if (!workflowId) {
        const created = await createWorkflow(base, `${sample.name}-input`, sample.definition)
        workflowId = created.workflowId
        patch({ sampleWorkflowId: workflowId })
      }
      await createWorkflowRun(base, workflowId, {})
    })
  }
  return { startRun, cycleCheck, missingCheck }
}

type RunActionOptions = {
  base: string
  activeRun: WorkflowRun | null
  trackRun: TrackRun
  runTask: RunTask
}

export function useRunActions(options: RunActionOptions) {
  const { base, activeRun, trackRun, runTask } = options
  const refreshRun = () => {
    if (!activeRun) return
    void runTask('refresh', async () => {
      trackRun(await advanceWorkflowRun(base, activeRun.runId))
    })
  }
  const resumeRun = () => {
    if (!activeRun) return
    void runTask('resume', async () => {
      trackRun(await resumeWorkflowRun(base, activeRun.runId))
    })
  }
  const decide = (step: WorkflowStep, decision: 'approve' | 'reject') => {
    if (!activeRun) return
    void runTask(`decide-${step.stepId}-${decision}`, async () => {
      trackRun(await decideWorkflowStep(base, activeRun.runId, step.stepId, decision))
    })
  }
  return { refreshRun, resumeRun, decide }
}
