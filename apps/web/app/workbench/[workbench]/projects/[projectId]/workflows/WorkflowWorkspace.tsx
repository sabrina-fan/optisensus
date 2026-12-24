'use client'

import { FormMessage } from '@optisensus/ui'
import { useCallback } from 'react'
import type { WorkflowRun } from '../../../../../../lib/workflow-types.ts'
import { RejectionPanel } from './RejectionPanel.tsx'
import { RunHistory } from './RunHistory.tsx'
import { RunPanel } from './RunPanel.tsx'
import { SamplePanel } from './SamplePanel.tsx'
import {
  activeRunOf,
  upsertRun,
  useRunActions,
  useSampleActions,
  useWorkflowTask,
  useWorkspaceData,
  type WorkspaceState,
} from './workflow-control.ts'
import styles from './workflows.module.css'

function WorkspaceFeedback({
  error,
  rejection,
  loading,
}: {
  error: string | null
  rejection: WorkspaceState['rejection']
  loading: boolean
}) {
  return (
    <>
      {error ? (
        <FormMessage kind="error" testId="workflow-error">
          {error}
        </FormMessage>
      ) : null}
      {rejection ? <RejectionPanel rejection={rejection} /> : null}
      {loading ? <p className={styles.panelNote}>正在加载工作流样例与运行历史…</p> : null}
    </>
  )
}

export function WorkflowWorkspace({ base, canWrite }: { base: string; canWrite: boolean }) {
  const { state, patch, setState } = useWorkspaceData(base)
  const { sample, runs, busy, error, rejection } = state
  const activeRun = activeRunOf(runs, state.activeRunId)
  const trackRun = useCallback(
    (run: WorkflowRun) => {
      setState((current) => ({
        ...current,
        runs: upsertRun(current.runs, run),
        activeRunId: run.runId,
      }))
    },
    [setState],
  )
  const runTask = useWorkflowTask(patch)
  const { startRun, cycleCheck, missingCheck } = useSampleActions({
    base,
    sample,
    sampleWorkflowId: state.sampleWorkflowId,
    patch,
    trackRun,
    runTask,
  })
  const { refreshRun, resumeRun, decide } = useRunActions({ base, activeRun, trackRun, runTask })

  return (
    <div className={styles.page} data-testid="workflow-workspace">
      <WorkspaceFeedback error={error} rejection={rejection} loading={state.loading} />
      {sample ? (
        <div className={styles.layout}>
          <div className={styles.column}>
            <SamplePanel
              sample={sample}
              canWrite={canWrite}
              busy={busy}
              onStart={startRun}
              onCycleCheck={cycleCheck}
              onMissingCheck={missingCheck}
            />
            <RunHistory
              runs={runs}
              activeRunId={activeRun?.runId ?? null}
              onSelect={(runId) => patch({ activeRunId: runId })}
            />
          </div>
          <RunPanel
            run={activeRun}
            canWrite={canWrite}
            busy={busy}
            onRefresh={refreshRun}
            onResume={resumeRun}
            onDecide={decide}
          />
        </div>
      ) : null}
    </div>
  )
}
