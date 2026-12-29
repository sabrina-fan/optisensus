'use client'

import type { RemakeWorkspaceController } from './use-remake-workspace.ts'
import { FramesPanel } from './RemakeFramesPanel.tsx'
import { ReferenceDetailPanel } from './RemakeReferenceDetail.tsx'
import { ReferenceImportPanel, ReferenceListPanel } from './RemakeReferencePanels.tsx'
import { RemakeDepthPanel } from './RemakeDepthPanel.tsx'
import { RemakeReplicaPanel } from './RemakeReplicaPanel.tsx'
import referenceStyles from './RemakeReference.module.css'
import styles from './Remake.module.css'

export function RemakeWorkspaceNotices({
  projectsLoading,
  projectsError,
  projectCount,
}: {
  projectsLoading: boolean
  projectsError: string | null
  projectCount: number
}) {
  return (
    <>
      {projectsError ? (
        <p className={styles.errorBanner} role="alert" data-testid="remake-projects-error">
          {projectsError}
        </p>
      ) : null}
      {!projectsLoading && !projectsError && projectCount === 0 ? (
        <p className={styles.notice} data-testid="remake-no-projects">
          当前工作空间暂无无限画布项目，请先在工作台创建项目后再导入参考片。
        </p>
      ) : null}
    </>
  )
}

export function RemakeWorkspaceSidebar({ state }: { state: RemakeWorkspaceController }) {
  return (
    <aside className={styles.sidebar}>
      <ReferenceImportPanel
        canWrite={state.canWrite}
        busy={state.busy}
        projectId={state.projectId}
        projectsLoading={state.projectsLoading}
        selectedFile={state.selectedFile}
        fileInputRef={state.fileInputRef}
        importStatus={state.importStatus}
        onFileChange={state.handleFileChange}
        onImport={() => void state.handleImport()}
      />
      <ReferenceListPanel
        references={state.references}
        loading={state.referencesLoading}
        error={state.referencesError}
        selectedReferenceId={state.selectedReferenceId}
        busy={state.busy}
        onSelect={state.handleSelectReference}
      />
    </aside>
  )
}

export function RemakeWorkspaceMain(props: { state: RemakeWorkspaceController; workspaceId: string }) {
  const { state, workspaceId } = props
  return (
    <section className={styles.mainColumn}>
      {state.selectedReference && (
        <nav className={referenceStyles.shortcuts} aria-label="参考片操作">
          <a href="#remake-plan">分镜复刻</a>
          <a href="#remake-frame">按时间取帧</a>
          <a href="#remake-depth">深度处理</a>
        </nav>
      )}
      <RemakeReplicaPanel
        workspaceId={workspaceId}
        projectId={state.projectId}
        canWrite={state.canWrite}
        reference={state.selectedReference}
        onDraftChange={state.setReplicaDraft}
        onWriteDenied={state.lockWrite}
      />
      <ReferenceDetailPanel
        key={state.selectedReference?.id ?? 'empty'}
        reference={state.selectedReference}
        canWrite={state.canWrite}
        busy={state.busy}
        actionStatus={state.actionStatus}
        onExtract={state.handleExtract}
      />
      <FramesPanel
        frames={state.frames}
        loading={state.framesLoading}
        error={state.framesError}
        selectedFrameId={state.selectedFrameId}
        canWrite={state.canWrite}
        busy={state.busy}
        onReconcile={(frameId) => void state.handleReconcile(frameId)}
      />
      <RemakeDepthPanel
        workspaceId={workspaceId}
        projectId={state.projectId}
        canWrite={state.canWrite}
        reference={state.selectedReference}
      />
    </section>
  )
}
