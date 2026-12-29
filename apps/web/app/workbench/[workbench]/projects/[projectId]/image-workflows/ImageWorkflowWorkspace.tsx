'use client'

import { useMemo } from 'react'
import { StateView } from '@optisensus/ui'
import { BindingList } from './BindingList.tsx'
import { BindingPanel } from './BindingPanel.tsx'
import { BindingSummary, RunComposer } from './RunComposer.tsx'
import { RunDetail } from './RunDetail.tsx'
import { RunHistory } from './RunHistory.tsx'
import {
  activeRunOf,
  selectedBindingOf,
  useImageWorkflowWorkspace,
  type ImageWorkflowController,
} from './image-workflow-state.ts'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import type { WorkspacePanelProps } from '../../../../blocks/WorkspacePanel.tsx'
import styles from './image-workflows.module.css'

function Feedback({ wf }: { wf: ImageWorkflowController }) {
  const { error, notice, loading } = wf.state
  if (wf.loadError)
    return (
      <div data-testid="image-workflow-error" data-error-code={wf.loadError.code}>
        <StateView
          kind="error"
          compact
          headingLevel={2}
          title="工作流加载失败"
          description={wf.loadError.message}
          details={wf.loadError.code}
          onRetry={wf.retryLoad}
          retryLabel="重新加载工作流"
        />
      </div>
    )
  return (
    <>
      {error ? (
        <div
          className={styles.errorBanner}
          role="alert"
          data-testid="image-workflow-error"
          data-error-code={error.code}
        >
          <strong>{error.code}</strong>
          <span>{error.message}</span>
        </div>
      ) : null}
      {notice ? (
        <p className={styles.noticeBanner} role="status" data-testid="image-workflow-notice">
          {notice}
        </p>
      ) : null}
      {loading ? (
        <p className={styles.panelNote} data-testid="image-workflow-loading">
          正在加载图片工作流模板、画布、绑定与运行历史…
        </p>
      ) : null}
    </>
  )
}

function ReadonlyNote() {
  return (
    <p className={styles.readonlyNote} data-testid="image-workflow-readonly-note">
      只读模式，可查看运行记录、结果与已绑定的模板。
    </p>
  )
}

export function ImageWorkflowWorkspace({
  base,
  templatesBase,
  canvasesBase,
  canWrite,
  canConfigure,
}: {
  base: string
  templatesBase: string
  canvasesBase: string
  canConfigure: boolean
  canWrite: boolean
}) {
  const wf = useImageWorkflowWorkspace({ base, templatesBase, canvasesBase, canWrite })
  return (
    <div className={styles.page} data-testid="image-workflow-workspace">
      <Feedback wf={wf} />
      {!canWrite ? <ReadonlyNote /> : null}
      {canWrite && !canConfigure && <p className={styles.panelNote}>已绑定的模板可填写参数并运行。</p>}
      {!wf.state.loading && !wf.loadError && (
        <WorkflowContent wf={wf} canWrite={canWrite} canConfigure={canConfigure} />
      )}
    </div>
  )
}

type WorkflowContentProps = {
  wf: ImageWorkflowController
  canWrite: boolean
  canConfigure: boolean
}

function WorkflowContent({ wf, canWrite, canConfigure }: WorkflowContentProps) {
  return canWrite ? (
    <WritableWorkflow wf={wf} canWrite={canWrite} canConfigure={canConfigure} />
  ) : (
    <ReadonlyWorkflow wf={wf} />
  )
}

function WritableWorkflow({ wf, canWrite, canConfigure }: Required<WorkflowContentProps>) {
  const { assets, inspector, main } = useMemo(
    () => writableContent(wf, canWrite, canConfigure),
    [wf, canWrite, canConfigure],
  )
  return (
    <WorkspaceLayout
      variant="canvas"
      mode="embedded"
      scroll="shared"
      label="图片工作流编辑"
      assets={assets}
      inspector={inspector}
    >
      {main}
    </WorkspaceLayout>
  )
}

function writableContent(wf: ImageWorkflowController, canWrite: boolean, canConfigure: boolean) {
  const binding = selectedBindingOf(wf.state)
  const run = activeRunOf(wf.state)
  const canBind = canWrite && canConfigure
  const bindings = <BindingList wf={wf} canBind={canBind} />
  const history = workflowHistory(wf, run)
  const assets: WorkspacePanelProps = {
    label: '模板与画布',
    children: (
      <BindingPanel wf={wf} canWrite={canBind}>
        {canWrite && bindings}
      </BindingPanel>
    ),
    collapsible: false,
    narrowPlacement: binding ? 'after' : 'before',
  }
  const inspector: WorkspacePanelProps = { label: '运行记录', children: history }
  const main = (
    <div className={styles.column}>
      <RunComposer wf={wf} canWrite={canWrite} binding={binding} />
      <RunDetail wf={wf} run={run} canWrite={canWrite} />
    </div>
  )
  return { assets, inspector, main }
}

function ReadonlyWorkflow({ wf }: Pick<WorkflowContentProps, 'wf'>) {
  const { assets, main } = useMemo(() => readonlyContent(wf), [wf])
  return (
    <WorkspaceLayout variant="canvas" mode="embedded" scroll="shared" label="图片工作流成果" assets={assets}>
      {main}
    </WorkspaceLayout>
  )
}

function readonlyContent(wf: ImageWorkflowController) {
  const binding = selectedBindingOf(wf.state)
  const run = activeRunOf(wf.state)
  const history = workflowHistory(wf, run)
  const assets: WorkspacePanelProps = {
    label: '记录与绑定',
    children: (
      <div className={styles.column}>
        {history}
        <BindingList wf={wf} canBind={false} />
      </div>
    ),
    collapsible: false,
    narrowPlacement: 'before',
  }
  const main = (
    <div className={styles.column}>
      {!run && <h2>运行结果</h2>}
      <RunDetail wf={wf} run={run} canWrite={false} />
      {binding && <BindingSummary binding={binding} />}
    </div>
  )
  return { assets, main }
}

function workflowHistory(wf: ImageWorkflowController, run: ReturnType<typeof activeRunOf>) {
  return (
    <RunHistory
      runs={wf.state.runs}
      activeRunId={run?.runId ?? null}
      busy={wf.state.busy !== null}
      onSelect={wf.selectRun}
    />
  )
}
