'use client'

import {
  defaultReplacementAsset,
  savePayloadOf,
  type EditorAssetOption,
} from '../../../../../../lib/editor-model.ts'
import type { EditorWorkspaceState } from './use-editor-workspace.ts'
import type { EditorLayer } from '../../../../../../lib/editor-types.ts'
import { EditorPauseTrimPanel } from './EditorPauseTrimPanel.tsx'
import { EditorSubtitleList } from './EditorSubtitleList.tsx'
import { ReplacementEditor } from './EditorDraftRows.tsx'
import styles from './editor.module.css'

function revealDraft(node: HTMLDivElement | null) {
  node?.scrollIntoView({ block: 'center', behavior: 'instant' })
}

function DraftHeading({ state, canWrite }: { state: EditorWorkspaceState; canWrite: boolean }) {
  const latest = state.editor?.currentRevision
  const viewed = state.viewDetail?.revision
  if (!canWrite)
    return (
      <span className={styles.hint} data-testid="editor-draft-readonly">
        只读查看修订 {viewed}
      </span>
    )
  if (state.copyRevision !== undefined)
    return (
      <div className={styles.actions} ref={revealDraft} key="copy" role="status">
        <strong>正在编辑修订 {state.copyRevision} 的副本</strong>
        <span className={styles.hint}>画面预览显示草稿替换。导出使用已保存版本。</span>
        <button type="button" className="os-button" disabled={state.busy} onClick={state.discardCopy}>
          放弃副本，返回原草稿
        </button>
      </div>
    )
  if (state.heldRevision !== undefined)
    return (
      <div className={styles.actions}>
        <strong>已返回修订 {state.heldRevision} 的未保存草稿</strong>
        <span className={styles.hint}>副本已另存。继续保存原草稿会创建新修订。</span>
        <button
          type="button"
          className="os-button"
          disabled={state.busy}
          onClick={() => {
            state.resetDraft()
            state.viewLatest()
          }}
        >
          放弃原草稿，载入最新修订
        </button>
      </div>
    )
  if (viewed !== undefined && viewed !== latest)
    return (
      <div className={styles.actions} key={viewed} ref={revealDraft}>
        <strong>只读回看修订 {viewed}</strong>
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={state.busy}
          onClick={state.startCopy}
        >
          基于此版编辑
        </button>
        <span className={styles.hint}>下方仍是修订 {latest} 的草稿。放弃副本可返回此草稿。</span>
      </div>
    )
  return <span className={styles.hint}>基于修订 {latest} · 保存为新版本</span>
}

function DraftEditors({
  state,
  assets,
  layers,
  fps,
  frameCount,
}: {
  state: EditorWorkspaceState
  assets: readonly EditorAssetOption[]
  layers: readonly EditorLayer[]
  fps: number
  frameCount: number
}) {
  const { draft } = state
  return (
    <>
      <EditorSubtitleList
        rows={draft.subtitles}
        prefix="editor-draft-subtitle"
        busy={state.busy}
        addLabel="新增字幕"
        onAdd={() => state.addSubtitle(fps, frameCount)}
        onChange={state.updateSubtitle}
        onRemove={state.removeSubtitle}
      />
      <ReplacementEditor
        rows={draft.replacements}
        assets={assets}
        layers={layers}
        busy={state.busy}
        onAdd={() =>
          state.addReplacement(
            defaultReplacementAsset(assets),
            fps,
            frameCount,
            0,
            state.selectedLayer ?? layers[0],
          )
        }
        onChange={state.updateReplacement}
        onRemove={state.removeReplacement}
      />
    </>
  )
}

function LayerCatalog({ state, canWrite }: { state: EditorWorkspaceState; canWrite: boolean }) {
  const { layers, selectedLayer } = state
  return (
    <fieldset
      className={styles.layerCatalog}
      data-testid="editor-layer-catalog"
      disabled={!canWrite || state.busy}
    >
      <legend className={styles.fieldLabel}>插入素材的目标图层</legend>
      {layers.map((layer) => (
        <label key={layer.zIndex} data-testid="editor-layer-catalog-row">
          <input
            type="radio"
            name="editor-layer"
            checked={(selectedLayer ?? layers[0])?.zIndex === layer.zIndex}
            onChange={() => state.selectLayer(layer)}
          />
          <span className={styles.grow}>
            {layer.label} · {layer.nodeId}/{layer.instance} · {layer.fromFrame}–{layer.toFrame} 帧
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function DraftActions({
  state,
  latestRevision,
}: {
  state: EditorWorkspaceState
  latestRevision: number | null
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={state.busy || latestRevision === null || state.pauseTrim.loading}
        data-testid="editor-save"
        onClick={() => {
          if (latestRevision === null) return
          void state.save(savePayloadOf(latestRevision, state.draft, state.pauseTrim.request))
        }}
      >
        {state.busy ? '处理中…' : '另存为新修订'}
      </button>
      <span className={styles.hint} data-testid="editor-draft-counts">
        {state.draft.replacements.length} 处替换 · {state.draft.subtitles.length} 条字幕
      </span>
    </div>
  )
}

export function EditorDraftPanel({
  state,
  assets,
  latestRevision,
  fps,
  frameCount,
  canWrite,
}: {
  state: EditorWorkspaceState
  assets: readonly EditorAssetOption[]
  latestRevision: number | null
  fps: number
  frameCount: number
  canWrite: boolean
}) {
  return (
    <section className={styles.panel} data-testid="editor-draft-panel">
      <DraftHeading state={state} canWrite={canWrite} />
      <LayerCatalog state={state} canWrite={canWrite} />

      {canWrite ? (
        <>
          <DraftActions state={state} latestRevision={latestRevision} />
          <DraftEditors
            state={state}
            assets={assets}
            layers={state.layers}
            fps={fps}
            frameCount={frameCount}
          />
        </>
      ) : null}
      <EditorPauseTrimPanel pause={state.pauseTrim} canWrite={canWrite} busy={state.busy} />
    </section>
  )
}
