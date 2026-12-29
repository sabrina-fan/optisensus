'use client'

import { FormMessage } from '@optisensus/ui'
import { useCallback, useEffect, useRef } from 'react'
import type { WorkflowRun } from '../../../../../../lib/workflow-types.ts'
import { PublishedWorkflows } from '../../../../PublishedWorkflows.tsx'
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
  retry,
}: {
  retry: () => void
  error: string | null
  rejection: WorkspaceState['rejection']
  loading: boolean
}) {
  const retrying = useRef(false)
  const feedback = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (loading) return
    if (error || rejection) feedback.current?.focus()
    else if (retrying.current) document.getElementById('workflow-current')?.focus()
    retrying.current = false
  }, [error, rejection, loading])
  return (
    <div className={styles.feedback} tabIndex={-1} ref={feedback}>
      {error ? (
        <>
          <FormMessage kind="error" testId="workflow-error">
            {error}
          </FormMessage>
          <p className={styles.panelNote}>重新读取样例和历史，不会再次提交任务。</p>
          <button
            type="button"
            className="os-button os-button--secondary"
            onClick={() => {
              retrying.current = true
              retry()
            }}
          >
            重新加载工作流
          </button>
        </>
      ) : null}
      {rejection ? <RejectionPanel rejection={rejection} /> : null}
      {loading ? (
        <p role="status" className={styles.panelNote}>
          正在加载工作流样例与运行历史…
        </p>
      ) : null}
    </div>
  )
}

function useWorkspace(base: string) {
  const { state, patch, setState, retry } = useWorkspaceData(base)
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

  return {
    sample,
    runs,
    busy: state.loading ? 'loading' : busy,
    retry,
    error,
    rejection,
    activeRun,
    trackRun,
    startRun,
    cycleCheck,
    missingCheck,
    refreshRun,
    resumeRun,
    decide,
    patch,
    loading: state.loading,
  }
}
type Props = { base: string; canWrite: boolean; configure: boolean | undefined }
export function WorkflowWorkspace(props: Props) {
  // 项目切换时一起丢弃上个项目的样例、运行、未完成请求和发布表单。
  return <ProjectWorkflows key={props.base} {...props} />
}
function ProjectWorkflows({ base, canWrite, configure }: Props) {
  const controller = useWorkspace(base)
  const { sample, trackRun, error, rejection, loading } = controller
  return (
    <div className={styles.page} data-testid="workflow-workspace">
      <WorkspaceFeedback error={error} rejection={rejection} loading={loading} retry={controller.retry} />
      {sample && (
        <nav className={styles.links} aria-label="工作流导航">
          <a href="#workflow-sample">样例编排</a>
          <a href="#workflow-current">当前运行</a>
          <a href="#workflow-history">运行历史 · {controller.runs.length}</a>
          {configure !== undefined && <a href="#workflow-published">已发布工作流</a>}
        </nav>
      )}
      <RunWorkspace controller={controller} canWrite={canWrite} configure={configure} />
      {sample && configure !== undefined && (
        <div id="workflow-published" className={styles.published} tabIndex={-1}>
          <PublishedWorkflows
            base={base}
            sample={sample}
            configure={configure}
            onRun={canWrite ? trackRun : undefined}
          />
        </div>
      )}
    </div>
  )
}
function RunWorkspace({
  controller,
  canWrite,
  configure,
}: Omit<Props, 'base'> & { controller: ReturnType<typeof useWorkspace> }) {
  const {
    sample,
    runs,
    busy,
    activeRun,
    startRun,
    cycleCheck,
    missingCheck,
    refreshRun,
    resumeRun,
    decide,
    patch,
  } = controller
  if (!sample) return null
  return (
    <div className={styles.layout}>
      <div className={styles.column}>
        <SamplePanel
          sample={sample}
          canWrite={canWrite}
          canCreate={configure ?? canWrite}
          busy={busy}
          onStart={startRun}
          onCycleCheck={cycleCheck}
          onMissingCheck={missingCheck}
        />
        <RunHistory
          runs={runs}
          activeRunId={activeRun?.runId ?? null}
          onSelect={(runId) => {
            patch({ activeRunId: runId })
            document.getElementById('workflow-current')?.focus()
          }}
        />
      </div>
      <RunPanel
        canCreate={configure ?? canWrite}
        run={activeRun}
        canWrite={canWrite}
        busy={busy}
        onRefresh={refreshRun}
        onResume={resumeRun}
        onDecide={decide}
      />
    </div>
  )
}
