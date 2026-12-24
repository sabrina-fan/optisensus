'use client'

import type { RemakeWorkspaceOption } from '../../../lib/remake-types.ts'
import {
  FramesPanel,
  ReferenceDetailPanel,
  ReferenceImportPanel,
  ReferenceListPanel,
  RemakeHeader,
  RemakeToolbar,
} from './RemakePanels.tsx'
import { useRemakeWorkspace } from './use-remake-workspace.ts'
import styles from './Remake.module.css'

export function RemakeWorkspace({
  workspaces,
  workspaceId,
  onWorkspaceChange,
}: {
  workspaces: readonly RemakeWorkspaceOption[]
  workspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
}) {
  const state = useRemakeWorkspace({ workspaceId, workspaces })
  return (
    <main
      className={styles.page}
      data-testid="remake-workbench"
      data-workspace-id={workspaceId}
      data-can-write={String(state.canWrite)}
    >
      <RemakeHeader />
      <RemakeToolbar
        workspaces={workspaces}
        workspaceId={workspaceId}
        onWorkspaceChange={onWorkspaceChange}
        projects={state.projects}
        projectId={state.projectId}
        onProjectChange={state.setProjectId}
        projectsLoading={state.projectsLoading}
        canWrite={state.canWrite}
        activeWorkspace={state.activeWorkspace}
        busy={state.busy}
        onRefresh={() => void state.handleRefresh()}
      />
      {state.projectsError ? (
        <p className={styles.errorBanner} role="alert" data-testid="remake-projects-error">
          {state.projectsError}
        </p>
      ) : null}
      {!state.projectsLoading && !state.projectsError && state.projects.length === 0 ? (
        <p className={styles.notice} data-testid="remake-no-projects">
          当前工作空间暂无无限画布项目，请先在工作台创建项目后再导入参考片。
        </p>
      ) : null}
      <div className={styles.layout}>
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
        <section className={styles.mainColumn}>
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
        </section>
      </div>
    </main>
  )
}
