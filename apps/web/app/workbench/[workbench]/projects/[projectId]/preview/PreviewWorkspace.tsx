'use client'

import { FormMessage } from '@optisensus/ui'
import type { PreviewView } from '../../../../../../lib/preview-model.ts'
import styles from './preview.module.css'
import { PreviewControls, PreviewMappingPanel } from './PreviewControlsPanel.tsx'
import { PreviewCleanupPanel, PreviewLeasePanel } from './PreviewLeaseCleanupPanels.tsx'
import { PreviewPlayer } from './PreviewPlayerPanel.tsx'
import { usePreviewWorkspace } from './use-preview-workspace.ts'

type WorkspaceState = ReturnType<typeof usePreviewWorkspace>

function PreviewEmpty() {
  return (
    <section className={styles.panel} data-testid="preview-empty">
      <h2>浏览器预览与代理视频</h2>
      <p className={styles.note}>
        选择素材后生成低分辨率代理：展示方向按 1280×720 盒等比缩放，帧率上限
        30fps；旋转与原片时基在映射时保留。
      </p>
    </section>
  )
}

function WorkspaceMessages({ state }: { state: WorkspaceState }) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="preview-load-error">
          {state.loadError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="preview-error">
          {state.error}
        </FormMessage>
      ) : null}
    </>
  )
}

function PreviewSidePanels({ state, canWrite }: { state: WorkspaceState; canWrite: boolean }) {
  return (
    <div className={styles.column}>
      <PreviewControls
        assets={state.assets}
        assetId={state.assetId}
        versionId={state.versionId}
        canWrite={canWrite}
        busy={state.busy}
        onSelect={state.handleSelect}
        onEnsure={state.runEnsure}
      />
      <PreviewMappingPanel
        ready={state.ready}
        seconds={state.mapInput}
        busy={state.busy}
        mapping={state.mapping}
        failure={state.mapFailure}
        onSeconds={state.setMapInput}
        onSubmit={state.runMap}
      />
      {state.preview ? (
        <PreviewLeasePanel
          preview={state.preview}
          leaseMessage={state.leaseMessage}
          busy={state.busy}
          canWrite={canWrite}
          onRelease={state.runRelease}
        />
      ) : null}
      <PreviewCleanupPanel
        canWrite={canWrite}
        busy={state.busy}
        cleanup={state.cleanup}
        error={state.cleanupError}
        onCleanup={state.runCleanup}
      />
    </div>
  )
}

function PreviewStage({ preview }: { preview: PreviewView | null }) {
  return (
    <div className={styles.column}>{preview ? <PreviewPlayer preview={preview} /> : <PreviewEmpty />}</div>
  )
}

export function PreviewWorkspace({
  base,
  canWrite,
  initialAssetId,
  initialVersionId,
}: {
  base: string
  canWrite: boolean
  initialAssetId: string
  initialVersionId: string
}) {
  const state = usePreviewWorkspace(base, canWrite, initialAssetId, initialVersionId)
  return (
    <div className={styles.page} data-testid="preview-workspace">
      <WorkspaceMessages state={state} />
      <div className={styles.layout}>
        <PreviewSidePanels state={state} canWrite={canWrite} />
        <PreviewStage preview={state.preview} />
      </div>
      <p
        className={styles.hiddenStatus}
        data-testid="preview-status"
        data-state={state.preview?.state ?? 'idle'}
      >
        {state.preview?.state ?? 'idle'}
      </p>
    </div>
  )
}
