'use client'

import { RenderCard, type RenderActionsProps } from './RenderCard.tsx'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import detailStyles from './script-video-detail.module.css'
import styles from './script-video.module.css'

function RenderList({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const state = controller.state
  if (!state.detail) {
    return (
      <p className={styles.empty} data-testid="script-video-renders-empty">
        未选择个人副本。
      </p>
    )
  }
  if (state.renders.length === 0) {
    return (
      <p className={styles.empty} data-testid="script-video-render-empty">
        {canWrite ? '还没有渲染记录。点击「隔离渲染」生成可播放、可归档的 MP4。' : '该副本暂无渲染记录。'}
      </p>
    )
  }
  const actions: RenderActionsProps = {
    onRetryRender: (renderId) => void controller.retryRender(renderId),
    onArchive: (renderId) => void controller.createArchive(renderId),
    onRetryArchive: (renderId) => void controller.retryArchive(renderId),
    onDownloadGrant: (renderId) => void controller.downloadGrant(renderId),
  }
  return (
    <ul className={detailStyles.renderList} data-testid="script-video-render-list">
      {state.renders.map((render) => (
        <RenderCard
          key={render.renderId}
          render={render}
          archive={state.archives[render.renderId]}
          grant={state.grants[render.renderId]}
          busy={state.busy !== null}
          canWrite={canWrite}
          actions={actions}
        />
      ))}
    </ul>
  )
}

export function RendersPanel({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const state = controller.state
  if (!state.detail) return null
  const busy = state.busy !== null
  return (
    <section id="script-renders" tabIndex={-1} className={styles.panel} data-testid="script-video-renders">
      <div className={styles.panelHead}>
        <div>
          <h2>渲染与下载</h2>
          <p className={styles.small}>
            {canWrite
              ? '使用已保存的版本渲染 MP4，归档后可获取短时下载授权。'
              : '归档完成的成片可申请短时下载授权。'}
          </p>
        </div>
        <button
          type="button"
          className={styles.button}
          data-testid="script-video-render-button"
          disabled={busy || !canWrite || !state.detail}
          onClick={() => void controller.createRender()}
        >
          隔离渲染
        </button>
      </div>
      <RenderList controller={controller} canWrite={canWrite} />
    </section>
  )
}
