'use client'

import {
  defaultReplacementAsset,
  savePayloadOf,
  type EditorAssetOption,
} from '../../../../../../lib/editor-model.ts'
import type { EditorWorkspaceState } from './use-editor-workspace.ts'
import { EditorPauseTrimPanel } from './EditorPauseTrimPanel.tsx'
import { EditorSubtitleList } from './EditorSubtitleList.tsx'
import { ReplacementEditor } from './EditorDraftRows.tsx'
import styles from './editor.module.css'

function DraftHeading({ currentRevision }: { currentRevision: number | null }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>修订编排</p>
        <h2>素材、字幕与另存修订</h2>
        <p className={styles.note}>
          当前草稿基于最新修订 {currentRevision ?? '—'}；保存将新增修订 {(currentRevision ?? 0) + 1}
          ，旧修订与原始素材保持不变。
        </p>
      </div>
      <span className={styles.badge}>只追加版本</span>
    </div>
  )
}

function DraftEditors({
  state,
  assets,
  fps,
  frameCount,
}: {
  state: EditorWorkspaceState
  assets: readonly EditorAssetOption[]
  fps: number
  frameCount: number
}) {
  const { draft } = state
  return (
    <>
      <ReplacementEditor
        rows={draft.replacements}
        assets={assets}
        busy={state.busy}
        onAdd={() => state.addReplacement(defaultReplacementAsset(assets), fps, frameCount)}
        onChange={state.updateReplacement}
        onRemove={state.removeReplacement}
      />
      <EditorSubtitleList
        rows={draft.subtitles}
        prefix="editor-draft-subtitle"
        busy={state.busy}
        addLabel="新增字幕"
        onAdd={() => state.addSubtitle(fps, frameCount)}
        onChange={state.updateSubtitle}
        onRemove={state.removeSubtitle}
      />
    </>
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
      <DraftHeading currentRevision={latestRevision} />
      <EditorPauseTrimPanel pause={state.pauseTrim} canWrite={canWrite} busy={state.busy} />
      {canWrite ? (
        <>
          <DraftEditors state={state} assets={assets} fps={fps} frameCount={frameCount} />
          <DraftActions state={state} latestRevision={latestRevision} />
        </>
      ) : (
        <p className={styles.note} data-testid="editor-draft-readonly">
          只读权限：不能添加替换片段、编辑字幕或另存修订。
        </p>
      )}
    </section>
  )
}
