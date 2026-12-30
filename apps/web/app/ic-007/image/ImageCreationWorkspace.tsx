'use client'

import { GenerationHistory } from '../../../lib/GenerationHistory.tsx'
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

type WorkspaceProps = {
  accountId: string
  workspaces: readonly ImageCreationWorkspaceOption[]
  workspace: ImageCreationWorkspaceOption
  onWorkspaceChange: (workspaceId: string) => void
}

export function ImageCreationWorkspace(props: WorkspaceProps) {
  const { accountId, workspaces, workspace, onWorkspaceChange } = props
  const controller = useImageCreationWorkspace(accountId, workspace, workspaces)
  const [referencesOpen, setReferencesOpen] = useState(true)
  if (controller.history.current?.denied) return <p role="alert">账号或项目权限已变化，请重新进入项目。</p>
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
          {controller.projectId && (
            <GenerationHistory history={controller.history} canWrite={controller.canWrite} />
          )}
        </section>
      </WorkspaceLayout>
    </main>
  )
}
