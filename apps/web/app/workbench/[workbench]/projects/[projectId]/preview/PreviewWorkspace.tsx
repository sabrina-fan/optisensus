'use client'

import { FormMessage } from '@optisensus/ui'
import { usePreviewAssets } from './use-preview-assets.ts'
import styles from './preview.module.css'
import { PreviewControls, PreviewMappingPanel, PreviewSource } from './PreviewControlsPanel.tsx'
import { PreviewCleanupPanel, PreviewLeasePanel } from './PreviewLeaseCleanupPanels.tsx'
import { PreviewPlayer } from './PreviewPlayerPanel.tsx'
import { usePreviewWorkspace } from './use-preview-workspace.ts'

type WorkspaceState = ReturnType<typeof usePreviewWorkspace>

function PreviewSession({
  base,
  canWrite,
  assetId,
  versionId,
}: {
  base: string
  canWrite: boolean
  assetId: string
  versionId: string
}) {
  const state = usePreviewWorkspace(base, canWrite, assetId, versionId)
  return (
    <>
      <PreviewControls
        versionId={versionId}
        canWrite={canWrite}
        busy={state.busy}
        onEnsure={state.runEnsure}
      />
      <div className={styles.stage} data-testid="preview-status" data-state={state.preview?.state ?? 'idle'}>
        {state.error && (
          <FormMessage kind="error" testId="preview-error">
            {state.error}
          </FormMessage>
        )}
        {state.preview ? (
          <PreviewPlayer preview={state.preview} />
        ) : (
          <p className={styles.note} data-testid="preview-empty">
            {state.error
              ? '可重新生成代理，或选择其他素材。'
              : versionId
                ? '代理按 1280 × 720 画框等比缩放，最高 30 fps。'
                : '请先在素材库上传视频，再选择原片。'}
          </p>
        )}
      </div>
      {versionId && <PreviewSidePanels state={state} canWrite={canWrite} />}
    </>
  )
}

function PreviewSidePanels({ state, canWrite }: { state: WorkspaceState; canWrite: boolean }) {
  return (
    <div className={styles.column}>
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
  const { assets, assetId, versionId, loadError, selectAsset } = usePreviewAssets(
    base,
    initialAssetId,
    initialVersionId,
  )
  return (
    <div className={styles.page} data-testid="preview-workspace">
      {loadError && (
        <FormMessage kind="error" testId="preview-load-error">
          {loadError}
        </FormMessage>
      )}
      <div className={styles.layout}>
        <PreviewSource assets={assets} assetId={assetId} versionId={versionId} onSelect={selectAsset} />
        <PreviewSession
          key={JSON.stringify([base, assetId, versionId])}
          base={base}
          canWrite={canWrite}
          assetId={assetId}
          versionId={versionId}
        />
      </div>
    </div>
  )
}
