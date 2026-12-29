'use client'

import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { useEffect, useRef } from 'react'
import { scriptVideoBasePath } from '../../../../../../lib/script-video-client.ts'
import { CopyEditorPanel } from './CopyEditorPanel.tsx'
import { CopyListPanel } from './CopyListPanel.tsx'
import { ExamplePanel, ExampleDetail } from './ExamplePanel.tsx'
import { RendersPanel } from './RendersPanel.tsx'
import { ScriptVideoMessages } from './ScriptVideoMessages.tsx'
import { TasksPanel } from './TasksPanel.tsx'
import { useScriptVideoWorkspace } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

function useWorkspaceFocus(state: ReturnType<typeof useScriptVideoWorkspace>['state']) {
  const launched = useRef(false)
  const copyId = state.detail?.copy.copyId
  const wasSelecting = useRef(false)
  useEffect(() => {
    if (wasSelecting.current && state.exampleDetail) document.getElementById('script-example')?.focus()
    wasSelecting.current = state.exampleLoading
  }, [state.exampleLoading, state.exampleDetail])
  useEffect(() => {
    if (state.loading) return
    if (launched.current && copyId) document.getElementById('script-editor')?.focus()
    launched.current = true
  }, [copyId, state.loading])
  useEffect(() => {
    if (state.error) document.getElementById('script-feedback')?.focus()
  }, [state.error])
}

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
  useWorkspaceFocus(state)
  return (
    <div className={styles.page} data-testid="script-video-workspace" data-can-write={String(canWrite)}>
      <ScriptVideoMessages controller={controller} canWrite={canWrite} />
      {state.loading && !state.detail && !state.exampleDetail ? (
        <p className={styles.note} data-testid="script-video-loading">
          正在加载只读示例、个人副本、模型配置与渲染记录…
        </p>
      ) : null}
      {(!state.loading && !state.loadError) || state.exampleDetail || state.detail ? (
        <WorkspaceContent controller={controller} canWrite={canWrite} />
      ) : null}
    </div>
  )
}

function WorkspaceContent({
  controller,
  canWrite,
}: {
  controller: ReturnType<typeof useScriptVideoWorkspace>
  canWrite: boolean
}) {
  const { state } = controller
  const results = <RendersPanel controller={controller} canWrite={canWrite} />
  const showResultsFirst = !canWrite && state.renders.length > 0
  const tools = {
    label: '示例与个人副本',
    children: (
      <div className={styles.topGrid}>
        <ExamplePanel controller={controller} />
        <CopyListPanel controller={controller} />
      </div>
    ),
  }
  return (
    <WorkspaceLayout
      variant="editor"
      label="脚本编辑与结果"
      toolbar={showResultsFirst && results}
      tools={tools}
    >
      <div className={styles.stack}>
        {state.detail && (
          <nav className={styles.links} aria-label="脚本视频分区">
            {state.exampleDetail && <a href="#script-example">示例</a>}
            <a href="#script-editor">副本详情</a>
            <a href="#script-tasks">生成任务</a>
            <a href="#script-renders">渲染与下载</a>
          </nav>
        )}
        <CopyEditorPanel controller={controller} canWrite={canWrite} />
        <TasksPanel controller={controller} canWrite={canWrite} />
        {!showResultsFirst && results}
        <ExampleDetail controller={controller} canWrite={canWrite} />
      </div>
    </WorkspaceLayout>
  )
}
