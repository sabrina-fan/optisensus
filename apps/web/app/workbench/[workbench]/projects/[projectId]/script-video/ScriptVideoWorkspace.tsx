'use client'

import { scriptVideoBasePath } from '../../../../../../lib/script-video-client.ts'
import { CopyEditorPanel } from './CopyEditorPanel.tsx'
import { CopyListPanel } from './CopyListPanel.tsx'
import { ExamplePanel } from './ExamplePanel.tsx'
import { RendersPanel } from './RendersPanel.tsx'
import { ScriptVideoMessages } from './ScriptVideoMessages.tsx'
import { TasksPanel } from './TasksPanel.tsx'
import { useScriptVideoWorkspace } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

export function ScriptVideoWorkspace({
  workspaceId,
  projectId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const base = scriptVideoBasePath(workspaceId, projectId)
  const controller = useScriptVideoWorkspace(base)
  const state = controller.state
  return (
    <div className={styles.page} data-testid="script-video-workspace" data-can-write={String(canWrite)}>
      <ScriptVideoMessages controller={controller} canWrite={canWrite} />
      {state.loading && !state.detail && !state.exampleDetail ? (
        <p className={styles.note} data-testid="script-video-loading">
          正在加载只读示例、个人副本、模型配置与渲染记录…
        </p>
      ) : null}
      {!state.loading || state.exampleDetail || state.detail ? (
        <>
          <div className={styles.topGrid}>
            <ExamplePanel controller={controller} canWrite={canWrite} />
            <CopyListPanel controller={controller} />
          </div>
          <CopyEditorPanel controller={controller} canWrite={canWrite} />
          <TasksPanel controller={controller} canWrite={canWrite} />
          <RendersPanel controller={controller} canWrite={canWrite} />
        </>
      ) : null}
    </div>
  )
}
