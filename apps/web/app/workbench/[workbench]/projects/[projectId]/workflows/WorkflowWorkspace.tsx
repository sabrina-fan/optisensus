'use client'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { ProjectToolbar } from '../../../../blocks/WorkspaceBlocks.tsx'

import type { ReactNode } from 'react'
import { PublishedWorkflows } from '../../../../PublishedWorkflows.tsx'
import { RunHistory } from './RunHistory.tsx'
import { RunPanel, RunSteps } from './RunPanel.tsx'
import { SamplePanel } from './SamplePanel.tsx'
import { WorkspaceFeedback } from './WorkspaceFeedback.tsx'
import { useWorkflowWorkspace } from './workflow-control.ts'
import styles from './WorkflowWorkspace.module.css'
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

type Controller = ReturnType<typeof useWorkflowWorkspace>

function runTimeline(controller: Controller, canWrite: boolean) {
  const { activeRun, busy, decide, runs, selectRun } = controller
  return (
    <>
      {activeRun && (
        <RunSteps
          key={activeRun.runId}
          steps={activeRun.steps}
          canWrite={canWrite}
          busy={busy}
          onDecide={decide}
        />
      )}
      <RunHistory runs={runs} activeRunId={activeRun?.runId ?? null} onSelect={selectRun} />
    </>
  )
}

function sampleTools(controller: Controller, canWrite: boolean, canCreate: boolean) {
  return {
    label: '样例编排',
    placement: controller.activeRun || !canWrite ? ('after' as const) : ('before' as const),
    children: controller.sample && (
      <SamplePanel
        sample={controller.sample}
        canWrite={canWrite}
        canCreate={canCreate}
        busy={controller.busy}
        onStart={controller.startRun}
        onCycleCheck={controller.cycleCheck}
        onMissingCheck={controller.missingCheck}
      />
    ),
  }
}

function ProjectWorkflows({ context, backLink, base, canWrite, configure }: Props) {
  const controller = useWorkflowWorkspace(base)
  const { sample, trackRun, failure, loading } = controller
  const canCreate = configure ?? canWrite
  return (
    <div className={styles.page} data-testid="workflow-workspace">
      <WorkflowToolbar
        context={context}
        backLink={backLink}
        runs={sample ? controller.runs.length : null}
        configure={configure}
      />
      <WorkspaceFeedback failure={failure} loading={loading} retry={controller.retry} />
      {sample && (
        <WorkspaceLayout
          variant="timeline"
          label="运行状态与操作"
          player={null}
          tools={sampleTools(controller, canWrite, canCreate)}
          timeline={
            <>
              {runTimeline(controller, canWrite)}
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
            </>
          }
        >
          <RunPanel
            canCreate={canCreate}
            run={controller.activeRun}
            canWrite={canWrite}
            busy={controller.busy}
            onRefresh={controller.refreshRun}
            onResume={controller.resumeRun}
          />
        </WorkspaceLayout>
      )}
    </div>
  )
}
