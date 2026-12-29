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
          当前账号为只读成员：可查看配方、模板、快照与核对结果，不能创建快照或执行渲染。
        </p>
      ) : null}
    </>
  )
}

function WorkspaceDetail({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useAnimationWorkspace>
  canWrite: boolean
}) {
  if (state.detail) {
    return (
      <AnimationSnapshotDetail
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
}: {
  asset: ReturnType<typeof useAnimationSelection>['selectedAsset']
  base: string
  library: string
}) {
  return (
    <figure className={styles.source} data-theme="dark" aria-label="输入素材预览">
      <figcaption>
        <span>{asset?.name ?? '输入素材预览'}</span> <a href={library}>素材库 ↗</a>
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
  const createSnapshot = async () => {
    if (selection.request) await state.create(selection.request)
  }
  const rendered = state.preview || state.final
  const source = (
    <AnimationSource
      asset={selection.selectedAsset}
      base={assetsBase}
      library={cyProjectLink(workspaceId, projectId, 'library')}
    />
  )
  return (
    <div className={styles.page} data-testid="animation-workspace" data-can-write={String(canWrite)}>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.loading && state.recipes.length === 0 ? (
        <p className={styles.note} data-testid="animation-loading">
          正在加载动画配方、模板、素材与快照…
        </p>
      ) : null}
      <div className={projectStyles.desk}>
        <div className={styles.stack}>
          {!rendered && source}
          <WorkspaceDetail state={state} canWrite={canWrite} />
        </div>
        <ResizablePanel title="快照与渲染" side="right" defaultWidth={400}>
          {rendered && <div className={styles.thumbnail}>{source}</div>}
          <AnimationCreatePanel
            selection={selection}
            busy={state.busy}
            canWrite={canWrite}
            onCreate={createSnapshot}
          />
          <AnimationSnapshotList
            snapshots={state.snapshots}
            selectedId={state.selectedId}
            busy={state.busy}
            onSelect={state.selectSnapshot}
            onRefresh={() => void state.refresh()}
          />
        </ResizablePanel>
      </div>
      <AnimationSpoken key={base} workspaceId={workspaceId} projectId={projectId} canWrite={canWrite} />
      <AnimationRecipePanel recipes={state.recipes} />
      <BundleAnimation {...{ workspaceId, projectId, state, selection, canWrite }} />
      <CyBundlePicker kind="cy-sound" workspaceId={workspaceId} projectId={projectId} />
    </div>
  )
}
