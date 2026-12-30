'use client'

import { useLayoutEffect, useRef } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { GenerationHistory } from '../../../../../../lib/GenerationHistory.tsx'
import { useGenerationHistory } from '../../../../../../lib/use-generation-history.ts'
import { VideoOrderHistory } from '../../../../../../lib/VideoOrderHistory.tsx'
import { PreviewPanel } from './VideoTaskResultParts.tsx'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { useVideoWorkspace, type WorkspaceProps } from './use-video-workspace.ts'
import { VideoTaskPanel } from './VideoTaskPanel.tsx'
import { videoPanelSlots, NoticeBar, VideoEditor, useVideoLayout } from './VideoWorkspaceChrome.tsx'
import styles from './video.module.css'

function useVideoFocus(state: VideoWorkspaceController) {
  const trigger = useRef<HTMLButtonElement | null>(null)
  const playback = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (state.busyKey !== null) return
    const button = trigger.current
    trigger.current = null
    if (!button?.isConnected || button.disabled || !button.getClientRects().length) return
    const active = document.activeElement
    if (active === document.body || (active?.id === 'video-editor' && active.contains(button))) {
      button.focus()
    }
  }, [state.busyKey])
  const player = state.preview && (
    <PreviewPanel
      preview={state.preview}
      onClose={() => {
        state.closePreview()
        playback.current?.focus()
      }}
    />
  )
  return { trigger, playback, player }
}

type ContentProps = WorkspaceProps & {
  picker: ReturnType<typeof useVideoLayout>
}

function useVideoHistory(props: ContentProps) {
  const { workspaceId, projectId, workbench } = props
  const raw = useVideoWorkspace(props)
  const history = useGenerationHistory(
    { accountId: props.storageScope, workspaceId, projectId, kind: 'video' },
    raw.tasks,
    workbench === 'ic',
  )
  const { tasks } = history
  const preview = tasks.some((task) => task.id === raw.preview?.taskId) ? raw.preview : null
  // 编辑器仍用全部原单判断能否提交。展示和成片链接只用本次核对可见的任务。
  const state = { ...raw, preview }
  return { state, history }
}

function VideoWorkspaceContent(props: ContentProps) {
  const { workspaceId, projectId, canWrite, workbench, picker } = props
  const { state, history } = useVideoHistory(props)
  const { trigger, playback, player } = useVideoFocus(state)
  if (history.current?.denied) return <p role="alert">账号或项目权限已变化，请重新进入项目。</p>
  return (
    <div
      className={styles.page}
      data-layout={canWrite ? picker.layout : 'side'}
      data-testid="video-workspace"
      onClickCapture={(event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null
        trigger.current = button
      }}
    >
      <WorkspaceLayout
        variant="editor"
        label="视频创作与结果"
        {...videoPanelSlots(state, canWrite, picker, history.tasks)}
      >
        <div className={styles.results} id="video-results" tabIndex={-1}>
          {!canWrite && <VideoEditor state={state} canWrite={false} />}
          {player}
          <NoticeBar notice={state.formErrors.includes(state.notice?.text ?? '') ? null : state.notice} />
          <VideoTaskPanel
            tasks={history.tasks}
            canWrite={canWrite}
            busyKey={state.busyKey}
            onRecover={(task) => void state.recoverTask(task)}
            onRetry={(task) => void state.retryTask(task)}
            onCollect={(task) => void state.collectTask(task, true)}
            onPlay={(task, registration) => {
              playback.current = trigger.current
              void state.playResult(task, registration)
            }}
            onDownload={(registration) => void state.downloadResult(registration)}
          />
          {workbench === 'ic' && <GenerationHistory history={history} canWrite={canWrite} />}
          {canWrite && (
            <VideoOrderHistory
              workspaceId={workspaceId}
              projectId={projectId}
              workbench={workbench}
              onReceipt={state.applyReceipt}
            />
          )}
        </div>
      </WorkspaceLayout>
    </div>
  )
}

export function VideoWorkspace(props: WorkspaceProps) {
  const picker = useVideoLayout()
  const { workbench, workspaceId, projectId, storageScope } = props
  const workspaceKey = JSON.stringify([workbench, workspaceId, projectId, storageScope])
  return <VideoWorkspaceContent key={workspaceKey} {...props} picker={picker} />
}
