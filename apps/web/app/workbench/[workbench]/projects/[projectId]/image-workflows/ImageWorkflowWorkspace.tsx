'use client'

import { BindingPanel } from './BindingPanel.tsx'
import { RunComposer } from './RunComposer.tsx'
import { RunDetail } from './RunDetail.tsx'
import { RunHistory } from './RunHistory.tsx'
import {
  activeRunOf,
  selectedBindingOf,
  useImageWorkflowWorkspace,
  type ImageWorkflowController,
} from './image-workflow-state.ts'
import { WorkspaceColumns } from '../../../../blocks/WorkspaceBlocks.tsx'
import styles from './image-workflows.module.css'

function Feedback({ wf }: { wf: ImageWorkflowController }) {
  const { error, notice, loading } = wf.state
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
      当前为只读成员：可查看绑定、运行历史、进度与归档，所有写操作按钮均保持禁用。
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
  const binding = selectedBindingOf(wf.state)
  const run = activeRunOf(wf.state)
  const busy = wf.state.busy !== null
  return (
    <div className={styles.page} data-testid="image-workflow-workspace">
      <Feedback wf={wf} />
      {!canWrite ? <ReadonlyNote /> : null}
      {canWrite && !canConfigure && (
        <p className={styles.panelNote}>
          请选择管理员已绑定的模板，填写本次参数并运行。模板和节点映射由工作台管理员维护。
        </p>
      )}
      {wf.state.loading ? null : (
        <div className={binding && canWrite ? styles.bound : undefined}>
          <WorkspaceColumns
            tools={<BindingPanel wf={wf} canWrite={canWrite && canConfigure} />}
            history={
              <RunHistory
                runs={wf.state.runs}
                activeRunId={run?.runId ?? null}
                busy={busy}
                onSelect={wf.selectRun}
              />
            }
          >
            <div className={styles.column}>
              <RunComposer wf={wf} canWrite={canWrite} binding={binding} />
              <RunDetail wf={wf} run={run} canWrite={canWrite} />
            </div>
          </WorkspaceColumns>
        </div>
      )}
    </div>
  )
}
