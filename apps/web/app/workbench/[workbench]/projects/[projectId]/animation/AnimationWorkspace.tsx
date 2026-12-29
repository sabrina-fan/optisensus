'use client'
import { AssetPicture } from '../../../../cy-start/AssetPicture.tsx'
import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import { BundleAnimation } from './BundleAnimation.tsx'

import projectStyles from '../../../../cy-start/project.module.css'
import { FormMessage, ResizablePanel } from '@optisensus/ui'
import { animationBasePath, animationTemplatesBasePath } from '../../../../../../lib/animation-client.ts'
import { previewBasePath } from '../../../../../../lib/preview-client.ts'
import { AnimationSpoken } from './AnimationSpoken.tsx'
import { AnimationCreatePanel } from './AnimationCreatePanel.tsx'
import { AnimationRecipePanel } from './AnimationRecipePanel.tsx'
import { AnimationSnapshotDetail } from './AnimationSnapshotDetail.tsx'
import { AnimationSnapshotList } from './AnimationSnapshotList.tsx'
import { useAnimationSelection } from './use-animation-selection.ts'
import { useAnimationWorkspace } from './use-animation-workspace.ts'
import styles from './animation.module.css'

function WorkspaceMessages({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useAnimationWorkspace>
  canWrite: boolean
}) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="animation-load-error">
          {state.loadError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="animation-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="animation-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="animation-readonly-note">
          可查看已有快照和渲染结果。需要新版本，请联系可写成员。
        </p>
      ) : null}
    </>
  )
}

function WorkspaceDetail({
  source,
  state,
  canWrite,
}: {
  state: ReturnType<typeof useAnimationWorkspace>
  canWrite: boolean
  source: React.ReactNode
}) {
  if (state.detail) {
    return (
      <AnimationSnapshotDetail
        source={source}
        detail={state.detail}
        preview={state.preview}
        final={state.final}
        consistency={state.consistency}
        consistencyState={state.consistencyState}
        consistencyError={state.consistencyError}
        busy={state.busy}
        canWrite={canWrite}
        onRender={state.render}
        onVerify={state.verify}
        onConsistency={state.runConsistency}
      />
    )
  }
  if (state.selectedId && state.detailLoading) {
    return (
      <p className={styles.note} data-testid="animation-detail-loading">
        正在加载快照详情与渲染授权…
      </p>
    )
  }
  return null
}

function AnimationSource({
  asset,
  base,
  library,
  frozen,
}: {
  frozen: boolean
  asset: { assetId: string; versionId: string; name: string } | null | undefined
  base: string
  library: string
}) {
  return (
    <figure className={styles.source} data-theme="dark" aria-label="输入素材预览">
      <figcaption>
        <span>
          {frozen && '快照素材 · '}
          {asset?.name ?? '输入素材预览'}
        </span>{' '}
        <a href={library}>素材库 ↗</a>
      </figcaption>
      {asset ? (
        <AssetPicture
          base={base}
          assetId={asset.assetId}
          versionId={asset.versionId}
          name={asset.name}
          kind="image"
        />
      ) : (
        <p>从项目素材库选择一张图片</p>
      )}
    </figure>
  )
}

type DeskProps = {
  state: ReturnType<typeof useAnimationWorkspace>
  selection: ReturnType<typeof useAnimationSelection>
  canWrite: boolean
  assetsBase: string
  library: string
}

function SnapshotStage({ state, selection, canWrite, assetsBase, library }: DeskProps) {
  const frozen = state.detail?.snapshot.input.asset
  const asset = frozen ?? selection.selectedAsset
  const showSource = canWrite || Boolean(asset)
  if (!showSource && !state.detailLoading) return null
  const source = (
    <div className={state.preview || state.final ? styles.thumbnail : undefined}>
      <AnimationSource asset={asset} base={assetsBase} library={library} frozen={!!frozen} />
    </div>
  )
  return (
    <div className={styles.stack}>
      {!state.detail && showSource && source}
      <WorkspaceDetail state={state} canWrite={canWrite} source={source} />
    </div>
  )
}

function SnapshotTools({ state, selection, canWrite, assetsBase, library }: DeskProps) {
  const createSnapshot = async () => {
    if (selection.request) await state.create(selection.request)
  }
  const frozen = state.detail?.snapshot.input.asset
  const edited = selection.selectedAsset
  const different = frozen && (edited?.assetId !== frozen.assetId || edited.versionId !== frozen.versionId)
  return (
    <ResizablePanel title="快照与渲染" side="right" defaultWidth={400}>
      {different && (canWrite || edited) && (
        <div className={styles.thumbnail}>
          <AnimationSource asset={edited} base={assetsBase} library={library} frozen={false} />
        </div>
      )}
      <AnimationCreatePanel
        selection={selection}
        busy={state.busy}
        canWrite={canWrite}
        onCreate={createSnapshot}
      />
      <AnimationSnapshotList
        canWrite={canWrite}
        snapshots={state.snapshots}
        selectedId={state.selectedId}
        busy={state.busy}
        onSelect={state.selectSnapshot}
        onRefresh={() => void state.refresh()}
      />
    </ResizablePanel>
  )
}

type WorkspaceProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
}

export function AnimationWorkspace({ workspaceId, projectId, canWrite }: WorkspaceProps) {
  const base = animationBasePath(workspaceId, projectId)
  const templatesBase = animationTemplatesBasePath(workspaceId)
  const assetsBase = previewBasePath(workspaceId, 'cy', projectId)
  const state = useAnimationWorkspace(base, templatesBase, assetsBase)
  const selection = useAnimationSelection(state.templates, state.assets)
  const library = cyProjectLink(workspaceId, projectId, 'library')
  const desk = { state, selection, canWrite, assetsBase, library }
  return (
    <div className={styles.page} data-testid="animation-workspace" data-can-write={String(canWrite)}>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.loading && state.recipes.length === 0 ? (
        <p className={styles.note} data-testid="animation-loading">
          正在加载动画配方、模板、素材与快照…
        </p>
      ) : null}
      <div className={projectStyles.desk}>
        <SnapshotStage {...desk} />
        <SnapshotTools {...desk} />
      </div>
      <AnimationSpoken key={base} workspaceId={workspaceId} projectId={projectId} canWrite={canWrite} />
      <AnimationRecipePanel recipes={state.recipes} />
      <BundleAnimation {...{ workspaceId, projectId, state, selection, canWrite }} />
      <CyBundlePicker kind="cy-sound" workspaceId={workspaceId} projectId={projectId} />
    </div>
  )
}
