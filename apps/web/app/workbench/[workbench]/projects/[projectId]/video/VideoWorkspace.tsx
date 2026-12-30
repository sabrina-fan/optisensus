'use client'

import { useLayoutEffect, useRef } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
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
    if (document.activeElement === document.body) trigger.current?.focus()
    trigger.current = null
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

function VideoWorkspaceContent(props: ContentProps) {
  const { workspaceId, projectId, canWrite, workbench, picker } = props
  const state = useVideoWorkspace(props)
  const { trigger, playback, player } = useVideoFocus(state)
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
      <WorkspaceLayout variant="editor" label="视频创作与结果" {...videoPanelSlots(state, canWrite, picker)}>
        <div className={styles.results} id="video-results" tabIndex={-1}>
          {!canWrite && <VideoEditor state={state} canWrite={false} />}
          {player}
          <NoticeBar notice={state.formErrors.includes(state.notice?.text ?? '') ? null : state.notice} />
          <VideoTaskPanel
            tasks={state.tasks}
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
