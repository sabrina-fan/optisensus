'use client'

import type { ImageCreationWorkspaceOption } from '../../../lib/image-creation-types.ts'
import { ImageCreationActionPanel } from './ImageCreationActionPanel.tsx'
import { ImageCreationHeader } from './ImageCreationHeader.tsx'
import { ImageCreationNotices } from './ImageCreationNotices.tsx'
import { ImageCreationOptionsPanel } from './ImageCreationOptionsPanel.tsx'
import { ImageCreationPromptPanel } from './ImageCreationPromptPanel.tsx'
import { ImageCreationReferencesPanel } from './ImageCreationReferencesPanel.tsx'
import { ImageCreationTaskDetail } from './ImageCreationTaskDetail.tsx'
import { ImageCreationTaskList } from './ImageCreationTaskList.tsx'
import { ImageCreationToolbar } from './ImageCreationToolbar.tsx'
import { useImageCreationWorkspace } from './use-image-creation-workspace.ts'
import styles from './ImageCreation.module.css'

export function ImageCreationWorkspace({
  workspaces,
  workspace,
  onWorkspaceChange,
}: {
  workspaces: readonly ImageCreationWorkspaceOption[]
  workspace: ImageCreationWorkspaceOption
  onWorkspaceChange: (workspaceId: string) => void
}) {
  const controller = useImageCreationWorkspace(workspace, workspaces)
  return (
    <main
      className={styles.page}
      data-testid="image-creation-workbench"
      data-workspace-id={workspace.id}
      data-project-id={controller.projectId}
      data-can-write={String(controller.canWrite)}
    >
      <ImageCreationHeader>
        <ImageCreationToolbar controller={controller} onWorkspaceChange={onWorkspaceChange} />
      </ImageCreationHeader>
      <ImageCreationNotices controller={controller} />
      <div className={styles.layout}>
        <aside className={styles.sidebar}>
          <ImageCreationPromptPanel controller={controller} />
          <ImageCreationOptionsPanel controller={controller} />
          <ImageCreationActionPanel controller={controller} />
        </aside>
        <section id="results" tabIndex={-1} className={styles.mainColumn}>
          <ImageCreationTaskDetail controller={controller} />
          <ImageCreationTaskList controller={controller} />
        </section>
        <ImageCreationReferencesPanel controller={controller} />
      </div>
    </main>
  )
}
