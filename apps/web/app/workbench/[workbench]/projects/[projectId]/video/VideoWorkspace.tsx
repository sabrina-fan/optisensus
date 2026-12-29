'use client'
import { WorkspaceColumns } from '../../../../blocks/WorkspaceBlocks.tsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { VideoOrderHistory } from '../../../../../../lib/VideoOrderHistory.tsx'

import type { VideoNotice } from '../../../../../../lib/video-generation-types.ts'
import styles from './video.module.css'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { useVideoWorkspace } from './use-video-workspace.ts'
import { VideoModelPanel } from './VideoModelPanel.tsx'
import { VideoTaskPanel } from './VideoTaskPanel.tsx'

function NoticeBar({ notice }: { notice: VideoNotice | null }) {
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'ok' ? styles.noticeOk : styles.noticeError}
      role={notice.tone === 'ok' ? 'status' : 'alert'}
      data-testid="video-notice"
      data-tone={notice.tone}
    >
      {notice.text}
    </p>
  )
}

function LoadStatus({
  loading,
  error,
  onRetry,
}: {
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <>
      {loading ? (
        <p role="status" className={styles.panel} data-testid="video-loading">
          正在加载授权视频模型与项目素材…
        </p>
      ) : null}
      {error ? (
        <div role="alert" className={styles.loadError} data-testid="video-load-error">
          <span>{error}</span>
          <button
            type="button"
            className={styles.ghostButton}
            data-testid="video-load-retry"
            onClick={onRetry}
          >
            重新加载
          </button>
        </div>
      ) : null}
    </>
  )
}

function VideoEditor({ state, canWrite }: { state: VideoWorkspaceController; canWrite: boolean }) {
  return state.loading || state.loadError ? (
    <LoadStatus loading={state.loading} error={state.loadError} onRetry={() => void state.reload()} />
  ) : (
    <VideoModelPanel state={state} canWrite={canWrite} />
  )
}

type Layout = 'side' | 'bottom'
const layoutKey = 'optisensus:project-video:layout'
function LayoutPicker({ layout, change }: { layout: Layout; change: (layout: Layout) => void }) {
  return (
    <div className={styles.layout} role="group" aria-label="生成参数位置">
      {(['side', 'bottom'] as const).map((value) => (
        <button
          type="button"
          key={value}
          aria-pressed={layout === value}
          onClick={() => {
            change(value)
            try {
              localStorage.setItem(layoutKey, value)
            } catch {
              /* 存储受限时仅在当前页切换。 */
            }
          }}
        >
          {value === 'side' ? '侧边' : '底部'}
        </button>
      ))}
    </div>
  )
}
function useLayout() {
  const [layout, change] = useState<Layout>('side')
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(layoutKey) === 'bottom') change('bottom')
    } catch {
      /* 默认侧边 */
    }
  }, [])
  return { layout, change }
}

type WorkspaceProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  workbench: 'ic' | 'cy'
}
export function VideoWorkspace({ workspaceId, projectId, canWrite, workbench }: WorkspaceProps) {
  const picker = useLayout()
  const state = useVideoWorkspace(workspaceId, projectId, canWrite, workbench)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const playback = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (state.busyKey !== null) return
    if (document.activeElement === document.body) trigger.current?.focus()
    trigger.current = null
  }, [state.busyKey])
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
      <LayoutPicker {...picker} />
      <WorkspaceColumns tools={<VideoEditor state={state} canWrite={canWrite} />}>
        <div className={styles.results} id="video-results" tabIndex={-1}>
          <NoticeBar notice={state.formErrors.includes(state.notice?.text ?? '') ? null : state.notice} />
          <VideoTaskPanel
            tasks={state.tasks}
            canWrite={canWrite}
            busyKey={state.busyKey}
            preview={state.preview}
            onRecover={(task) => void state.recoverTask(task)}
            onRetry={(task) => void state.retryTask(task)}
            onCollect={(task) => void state.collectTask(task, true)}
            onPlay={(task, registration) => {
              playback.current = trigger.current
              void state.playResult(task, registration)
            }}
            onDownload={(registration) => void state.downloadResult(registration)}
            onClosePreview={() => {
              state.closePreview()
              playback.current?.focus()
            }}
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
      </WorkspaceColumns>
    </div>
  )
}
