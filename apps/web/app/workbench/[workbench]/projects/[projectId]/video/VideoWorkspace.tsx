'use client'

import { useLayoutEffect, useRef } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { VideoOrderHistory } from '../../../../../../lib/VideoOrderHistory.tsx'
import { PreviewPanel } from './VideoTaskResultParts.tsx'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { useVideoWorkspace } from './use-video-workspace.ts'
import { VideoTaskPanel } from './VideoTaskPanel.tsx'
import { videoPanelSlots } from './VideoModelPanel.tsx'
import {
  LayoutPicker,
  NoticeBar,
  VideoEditor,
  useVideoLayout,
  type VideoLayout,
} from './VideoWorkspaceChrome.tsx'
import styles from './video.module.css'

type WorkspaceProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  workbench: 'ic' | 'cy'
  storageScope?: string
}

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

type ContentProps = Omit<WorkspaceProps, 'storageScope'> & {
  storageScope: string
  picker: { layout: VideoLayout; change: (layout: VideoLayout) => void }
}

function VideoWorkspaceContent({
  workspaceId,
  projectId,
  canWrite,
  workbench,
  storageScope,
  picker,
}: ContentProps) {
  const state = useVideoWorkspace(workspaceId, projectId, canWrite, workbench, storageScope)
  const { trigger, playback, player } = useVideoFocus(state)
  return (
    <div
      className={styles.page}
      data-layout={picker.layout}
      data-testid="video-workspace"
      onClickCapture={(event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null
        trigger.current = button
      }}
    >
      <WorkspaceLayout
        variant="editor"
        label="视频创作与结果"
        toolbar={<LayoutPicker {...picker} />}
        tools={{
          label: '视频创作参数',
          placement: picker.layout === 'bottom' ? 'bottom' : canWrite ? 'before' : 'after',
          children: <VideoEditor state={state} canWrite={canWrite} />,
        }}
        {...videoPanelSlots(state, canWrite)}
        player={player}
      >
        <div className={styles.results} id="video-results" tabIndex={-1}>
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

export function VideoWorkspace({
  workspaceId,
  projectId,
  canWrite,
  workbench,
  storageScope = 'browser',
}: WorkspaceProps) {
  const picker = useVideoLayout()
  const workspaceKey = JSON.stringify([workbench, workspaceId, projectId, storageScope])
  return (
    <VideoWorkspaceContent
      key={workspaceKey}
      workspaceId={workspaceId}
      projectId={projectId}
      canWrite={canWrite}
      workbench={workbench}
      storageScope={storageScope}
      picker={picker}
    />
  )
}
