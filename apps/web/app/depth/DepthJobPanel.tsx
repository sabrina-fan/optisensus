'use client'

import { useState } from 'react'
import type { DepthJob } from '../../lib/depth-types.ts'
import type { CanvasDepthTarget, DepthFormDraft, DepthStatusLine } from './depth-job-model.ts'
import { initialDraft, resolveTarget, submitDraft, useSourceSelection } from './depth-panel-state.ts'
import { useDepthJobs, type DepthJobsController } from './use-depth-jobs.ts'
import { ActionRow, DetailSlot, JobList, PanelHeader, StatusLine, TargetInputs } from './DepthPanelParts.tsx'
import styles from './DepthJobPanel.module.css'

export type DepthJobPanelProps = {
  testId: string
  heading: string
  hint: string
  workspaceId: string
  workbench: string
  projectId: string
  canWrite: boolean
  target: CanvasDepthTarget
  defaultProfileKey?: string
  defaultFrameCount?: number
  onSettled?: (job: DepthJob) => void | Promise<void>
}

function useDraftFields(
  scope: string,
  target: CanvasDepthTarget,
  defaultProfileKey: string | undefined,
  defaultFrameCount: number | undefined,
) {
  const [draft, setDraft] = useState<DepthFormDraft>(() =>
    initialDraft(target, defaultProfileKey, defaultFrameCount),
  )
  const [formError, setFormError] = useState<DepthStatusLine | null>(null)
  const [activeScope, setScope] = useState(scope)
  if (scope !== activeScope) {
    setScope(scope)
    setFormError(null)
    setDraft(initialDraft(target, defaultProfileKey, defaultFrameCount))
  }
  function handlePatch(patch: Partial<DepthFormDraft>): void {
    setFormError(null)
    setDraft((current) => ({ ...current, ...patch }))
  }
  return { draft, formError, setFormError, handlePatch }
}

function actionPropsOf(
  canWrite: boolean,
  busy: boolean,
  selectedJob: DepthJob | null,
  controller: DepthJobsController,
) {
  return {
    canWrite,
    busy,
    selectedJob,
    onReconcile: () => {
      if (selectedJob) void controller.reconcile(selectedJob.id)
    },
    onCancel: () => {
      if (selectedJob) void controller.cancel(selectedJob.id)
    },
  }
}

function listPropsOf(controller: DepthJobsController, busy: boolean, clearError: () => void) {
  return {
    jobs: controller.jobs,
    selectedJobId: controller.selectedJobId,
    loading: controller.listLoading,
    error: controller.listError,
    busy,
    onSelect: (jobId: string) => {
      clearError()
      controller.setSelectedJobId(jobId)
    },
    onRefresh: () => void controller.refresh(),
  }
}

function useDepthJobPanelState(props: DepthJobPanelProps) {
  const { workspaceId, workbench, projectId, canWrite, target } = props
  const selection = useSourceSelection(target)
  const resolved = resolveTarget(target, selection.selectedSourceNodeId)
  const scope = JSON.stringify([workspaceId, workbench, projectId, resolved, canWrite])
  const { draft, formError, setFormError, handlePatch } = useDraftFields(
    scope,
    target,
    props.defaultProfileKey,
    props.defaultFrameCount,
  )
  const controller = useDepthJobs({
    workspaceId,
    workbench,
    projectId,
    canWrite,
    ...(props.onSettled === undefined ? {} : { onSettled: props.onSettled }),
  })
  const status = formError ?? controller.status
  const busy = controller.busy !== null
  function handleSourceChange(nodeId: string): void {
    setFormError(null)
    selection.setSelectedSourceNodeId(nodeId)
  }
  function handleSubmit(custom?: DepthFormDraft): void {
    submitDraft(custom ?? draft, resolved, setFormError, controller.submit)
  }
  const selectedJob = controller.selectedJob
  return {
    status,
    targetProps: {
      scope,
      workspaceId,
      workbench,
      target,
      resolved,
      draft,
      selectedSourceNodeId: selection.selectedSourceNodeId,
      canWrite,
      busy,
      submitting: controller.busy === 'submit',
      projectId,
      onPatch: handlePatch,
      onSourceChange: handleSourceChange,
      onSubmit: handleSubmit,
    },
    actionProps: actionPropsOf(canWrite, busy, selectedJob, controller),
    listProps: listPropsOf(controller, busy, () => setFormError(null)),
    detailProps: { workspaceId, workbench, projectId, job: selectedJob },
  }
}

export function DepthJobPanel(props: DepthJobPanelProps) {
  const state = useDepthJobPanelState(props)
  const job = state.detailProps.job
  const failedHere =
    job?.status === 'failed' && job.id === state.status.jobId && state.status.code === job.error?.code
  const status = <StatusLine status={state.status} />
  return (
    <section
      className={styles.panel}
      data-testid={props.testId}
      data-workspace-id={props.workspaceId}
      data-project-id={props.projectId}
      data-trigger={props.target.trigger}
      data-can-write={String(props.canWrite)}
    >
      <PanelHeader heading={props.heading} hint={props.hint} />
      <TargetInputs {...state.targetProps} />
      {!failedHere && status}
      <ActionRow {...state.actionProps} />
      <DetailSlot {...state.detailProps}>{failedHere && status}</DetailSlot>
      <JobList {...state.listProps} />
    </section>
  )
}
