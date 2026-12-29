'use client'

import { useRef, type ReactNode } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { useParams, useSearchParams } from 'next/navigation.js'
import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import { FormMessage } from '@optisensus/ui'
import { usePreviewAssets } from './use-preview-assets.ts'
import styles from './preview.module.css'
import { PreviewControls, PreviewMappingPanel, PreviewSource } from './PreviewControlsPanel.tsx'
import { PreviewCleanupPanel, PreviewLeasePanel } from './PreviewLeaseCleanupPanels.tsx'
import { OriginalMedia } from './OriginalMedia.tsx'
import { PreviewPlayer } from './PreviewPlayerPanel.tsx'
import { usePreviewWorkspace } from './use-preview-workspace.ts'

type WorkspaceState = ReturnType<typeof usePreviewWorkspace>

function LibraryLink({ canWrite }: { canWrite: boolean }) {
  const { projectId, workbench } = useParams<{ projectId: string; workbench: string }>()
  const workspace = useSearchParams().get('workspaceId')
  const library = workspace && workbench === 'cy' && cyProjectLink(workspace, projectId, 'library')
  if (!library) return null
  return (
    <a href={library + (canWrite ? '#import-media' : '#library-items')}>
      {canWrite ? '前往素材库' : '查看素材库'}
    </a>
  )
}

function PreviewNotice({
  canWrite,
  versionId,
  state,
}: {
  canWrite: boolean
  versionId: string
  state: WorkspaceState
}) {
  if (state.error)
    return (
      <p className={styles.note} data-testid="preview-empty">
        重试生成，或选择其他素材。
      </p>
    )
  if (state.busy)
    return (
      <p className={styles.note} role="status">
        正在准备代理…
      </p>
    )
  if (versionId && canWrite)
    return (
      <p className={styles.note} data-testid="preview-empty">
        代理按 1280 × 720 画框等比缩放，最高 30 fps。
      </p>
    )
  return (
    <div className={styles.empty} data-testid="preview-empty">
      <p>{versionId ? '暂时无法读取该素材。' : '项目中暂无可预览的视频。'}</p>
      <LibraryLink canWrite={canWrite} />
    </div>
  )
}

function PreviewSession({
  base,
  canWrite,
  assetId,
  versionId,
  source,
  original,
}: {
  base: string
  canWrite: boolean
  assetId: string
  versionId: string
  source: ReactNode
  original: ReactNode
}) {
  const state = usePreviewWorkspace(base, canWrite, assetId, versionId)
  const tools =
    canWrite && versionId
      ? {
          label: '帧映射与缓存',
          children: <PreviewTools state={state} canWrite={canWrite} />,
        }
      : null
  return (
    <WorkspaceLayout
      variant="browser"
      label="素材预览"
      toolbar={
        <div className={styles.selection}>
          {source}
          <PreviewControls
            versionId={versionId}
            canWrite={canWrite}
            busy={state.busy}
            onEnsure={state.runEnsure}
          />
        </div>
      }
      {...(tools && { inspector: tools })}
    >
      <PreviewStage state={state} original={original} canWrite={canWrite} versionId={versionId} />
    </WorkspaceLayout>
  )
}

function PreviewStage({
  state,
  original,
  canWrite,
  versionId,
}: {
  state: WorkspaceState
  original: ReactNode
  canWrite: boolean
  versionId: string
}) {
  return (
    <div className={styles.stage} data-testid="preview-status" data-state={state.preview?.state ?? 'idle'}>
      {state.error && (
        <FormMessage kind="error" testId="preview-error">
          {state.error}
        </FormMessage>
      )}
      {original ??
        (state.preview ? (
          <PreviewPlayer preview={state.preview} />
        ) : (
          <PreviewNotice state={state} canWrite={canWrite} versionId={versionId} />
        ))}
      <ExportNote />
      {state.preview && (
        <PreviewLeasePanel
          preview={state.preview}
          leaseMessage={state.leaseMessage}
          busy={state.busy}
          canWrite={canWrite}
          onRelease={state.runRelease}
        />
      )}
    </div>
  )
}

function PreviewTools({ state, canWrite }: { state: WorkspaceState; canWrite: boolean }) {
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
  const refocus = useRef(false)
  const selected = assets.find((asset) => asset.id === assetId)
  return (
    <div className={styles.page} data-testid="preview-workspace">
      {loadError && (
        <FormMessage kind="error" testId="preview-load-error">
          {loadError}
        </FormMessage>
      )}
      <PreviewSession
        key={JSON.stringify([base, canWrite, assetId, versionId])}
        base={base}
        canWrite={canWrite}
        assetId={assetId}
        versionId={versionId}
        source={
          <PreviewSource
            assets={assets}
            assetId={assetId}
            versionId={versionId}
            selectRef={(node) => {
              if (node && refocus.current) {
                refocus.current = false
                node.focus({ preventScroll: true })
              }
            }}
            onSelect={(id) => {
              refocus.current = true
              selectAsset(id)
            }}
          />
        }
        original={
          !canWrite && selected && versionId ? (
            <OriginalMedia base={base} asset={selected} versionId={versionId}>
              <LibraryLink canWrite={false} />
            </OriginalMedia>
          ) : null
        }
      />
    </div>
  )
}

function ExportNote() {
  return (
    <p className={styles.guarantee} data-testid="preview-export-guarantee">
      正式导出只读取原版本，代理仅用于浏览器预览。
    </p>
  )
}
