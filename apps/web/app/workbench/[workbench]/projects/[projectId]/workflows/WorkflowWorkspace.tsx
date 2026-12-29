'use client'
import { ProjectToolbar, WorkspaceColumns } from '../../../../blocks/WorkspaceBlocks.tsx'

import { FormMessage } from '@optisensus/ui'
import { type ReactNode, useCallback, useEffect, useRef } from 'react'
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
    selectRun: (activeRunId: string) => {
      patch({ activeRunId })
      document.getElementById('workflow-current')?.focus()
    },
    loading: state.loading,
  }
}
type Props = {
  context: ReactNode
  backLink: ReactNode
  base: string
  canWrite: boolean
  configure: boolean | undefined
}
export function WorkflowWorkspace(props: Props) {
  // 项目切换时一起丢弃上个项目的样例、运行、未完成请求和发布表单。
  return <ProjectWorkflows key={props.base} {...props} />
}
function WorkflowToolbar({
  context,
  backLink,
  runs,
  configure,
}: Pick<Props, 'context' | 'backLink' | 'configure'> & { runs: number | null }) {
  return (
    <ProjectToolbar
      title="创作工作流"
      context={context}
      actions={
        <>
          {runs !== null && (
            <nav className={styles.links} aria-label="工作流导航">
              <a href="#workflow-sample">样例编排</a>
              <a href="#workflow-current">当前运行</a>
              <a href="#workflow-history">运行历史 · {runs}</a>
              {configure !== undefined && <a href="#workflow-published">已发布工作流</a>}
            </nav>
          )}
          {backLink}
        </>
      }
    />
  )
}

function ProjectWorkflows({ context, backLink, base, canWrite, configure }: Props) {
  const controller = useWorkspace(base)
  const { sample, trackRun, error, rejection, loading } = controller
  const canCreate = configure ?? canWrite
  return (
    <div className={styles.page} data-testid="workflow-workspace">
      <WorkflowToolbar
        context={context}
        backLink={backLink}
        runs={sample ? controller.runs.length : null}
        configure={configure}
      />
      <WorkspaceFeedback error={error} rejection={rejection} loading={loading} retry={controller.retry} />
      {sample && (
        <WorkspaceColumns
          tools={
            <SamplePanel
              sample={sample}
              canWrite={canWrite}
              canCreate={canCreate}
              busy={controller.busy}
              onStart={controller.startRun}
              onCycleCheck={controller.cycleCheck}
              onMissingCheck={controller.missingCheck}
            />
          }
          history={
            <RunHistory
              runs={controller.runs}
              activeRunId={controller.activeRun?.runId ?? null}
              onSelect={controller.selectRun}
            />
          }
        >
          <RunPanel
            canCreate={canCreate}
            run={controller.activeRun}
            canWrite={canWrite}
            busy={controller.busy}
            onRefresh={controller.refreshRun}
            onResume={controller.resumeRun}
            onDecide={controller.decide}
          />
          {configure !== undefined && (
            <div id="workflow-published" className={styles.published} tabIndex={-1}>
              <PublishedWorkflows
                base={base}
                sample={sample}
                configure={configure}
                onRun={canWrite ? trackRun : undefined}
              />
            </div>
          )}
        </WorkspaceColumns>
      )}
    </div>
  )
}
