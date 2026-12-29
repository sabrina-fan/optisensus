'use client'

import type { RemakeWorkspaceOption } from '../../../lib/remake-types.ts'
import { ProjectImport } from './ui-ux-remake-import.tsx'
import { RemakeHeader, RemakeToolbar } from './RemakeToolbar.tsx'
import {
  RemakeWorkspaceMain,
  RemakeWorkspaceNotices,
  RemakeWorkspaceSidebar,
} from './RemakeWorkspaceSections.tsx'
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
      <ProjectImport workspaceId={workspaceId} />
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
      <RemakeWorkspaceNotices
        projectsLoading={state.projectsLoading}
        projectsError={state.projectsError}
        projectCount={state.projects.length}
      />
      <div className={styles.layout}>
        <RemakeWorkspaceSidebar state={state} />
        <RemakeWorkspaceMain state={state} workspaceId={workspaceId} />
      </div>
    </main>
  )
}
