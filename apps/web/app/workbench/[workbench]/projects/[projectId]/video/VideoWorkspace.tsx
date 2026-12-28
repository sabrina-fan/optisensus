'use client'
import { VideoOrderHistory } from '../../../../../../lib/VideoOrderHistory.tsx'

import type { VideoNotice } from '../../../../../../lib/video-generation-types.ts'
import styles from './video.module.css'
import { useVideoWorkspace } from './use-video-workspace.ts'
import { VideoModelPanel } from './VideoModelPanel.tsx'
import { VideoTaskPanel } from './VideoTaskPanel.tsx'

function NoticeBar({ notice }: { notice: VideoNotice | null }) {
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'ok' ? styles.noticeOk : styles.noticeError}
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
        <p className={styles.metaText} data-testid="video-loading">
          正在加载授权视频模型与项目素材…
        </p>
      ) : null}
      {error ? (
        <div className={styles.loadError} data-testid="video-load-error">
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

type WorkspaceProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  workbench: 'ic' | 'cy'
}
export function VideoWorkspace({ workspaceId, projectId, canWrite, workbench }: WorkspaceProps) {
  const state = useVideoWorkspace(workspaceId, projectId, canWrite, workbench)
  return (
    <div className={styles.page} data-testid="video-workspace">
      {canWrite && (
        <VideoOrderHistory
          workspaceId={workspaceId}
          projectId={projectId}
          workbench={workbench}
          onReceipt={state.applyReceipt}
        />
      )}
      <NoticeBar notice={state.notice} />
      <LoadStatus loading={state.loading} error={state.loadError} onRetry={() => void state.reload()} />
      <div className={styles.layout}>
        <VideoModelPanel
          wire={state.wire}
          policies={state.policies}
          selectedPolicy={state.selectedPolicy}
          draft={state.draft}
          assets={state.assets}
          canWrite={canWrite}
          busy={state.busyKey !== null}
          formErrors={state.formErrors}
          onSelectModel={state.selectModel}
          onCameraChange={state.setCamera}
          onParameterChange={state.setParameter}
          onAspectRatioChange={state.setAspectRatio}
          onCountChange={state.setCount}
          onAddReference={state.addReference}
          onReferenceRoleChange={state.setReferenceRole}
          onReferenceAssetChange={state.setReferenceAsset}
          onRemoveReference={state.removeReference}
          onSubmit={() => void state.submit()}
        />
        <VideoTaskPanel
          tasks={state.tasks}
          canWrite={canWrite}
          busyKey={state.busyKey}
          preview={state.preview}
          onRecover={(task) => void state.recoverTask(task)}
          onRetry={(task) => void state.retryTask(task)}
          onCollect={(task) => void state.collectTask(task, true)}
          onPlay={(task, registration) => void state.playResult(task, registration)}
          onDownload={(registration) => void state.downloadResult(registration)}
          onClosePreview={state.closePreview}
        />
      </div>
    </div>
  )
}
