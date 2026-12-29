'use client'

import { useState } from 'react'
import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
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
  const [referencesOpen, setReferencesOpen] = useState(true)
  return (
    <main
      className={styles.page}
      data-testid="image-creation-workbench"
      data-workspace-id={workspace.id}
      data-project-id={controller.projectId}
      data-can-write={String(controller.canWrite)}
    >
      <WorkspaceLayout
        variant="editor"
        label="生成结果与历史"
        toolbar={
          <>
            <ImageCreationHeader>
              <ImageCreationToolbar controller={controller} onWorkspaceChange={onWorkspaceChange} />
            </ImageCreationHeader>
            <ImageCreationNotices controller={controller} />
          </>
        }
        tools={{
          label: '图片生成工具',
          children: (
            <aside className={styles.sidebar}>
              <ImageCreationPromptPanel controller={controller} />
              <ImageCreationOptionsPanel controller={controller} />
              <ImageCreationActionPanel
                controller={controller}
                onShowReferences={() => setReferencesOpen(true)}
              />
            </aside>
          ),
        }}
        inspector={{
          label: '参考素材',
          open: referencesOpen,
          onOpenChange: setReferencesOpen,
          children: <ImageCreationReferencesPanel controller={controller} />,
        }}
      >
        <section id="results" tabIndex={-1} className={styles.mainColumn}>
          <ImageCreationTaskDetail controller={controller} />
          <ImageCreationTaskList controller={controller} />
        </section>
      </WorkspaceLayout>
    </main>
  )
}
