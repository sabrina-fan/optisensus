'use client'

import projectStyles from '../../../../cy-start/project.module.css'
import { FormMessage, ResizablePanel } from '@optisensus/ui'
import { useMemo } from 'react'
import { editorBasePath } from '../../../../../../lib/editor-client.ts'
import { editorAssetOptions } from '../../../../../../lib/editor-model.ts'
import { previewBasePath } from '../../../../../../lib/preview-client.ts'
import { EditorDraftPanel } from './EditorDraftPanel.tsx'
import { EditorExportPanel } from './EditorExportPanel.tsx'
import { EditorHandoffPanel } from './EditorHandoffPanel.tsx'
import { EditorHistoryPanel } from './EditorHistoryPanel.tsx'
import { EditorPreviewPanel } from './EditorPreviewPanel.tsx'
import { EditorSetupPanel } from './EditorSetupPanel.tsx'
import { EditorSoundPanel } from './EditorSoundPanel.tsx'
import { useEditorDelivery } from './use-editor-delivery.ts'
import { useEditorWorkspace } from './use-editor-workspace.ts'
import styles from './editor.module.css'

function WorkspaceMessages({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useEditorWorkspace>
  canWrite: boolean
}) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="editor-load-error">
          {state.loadError}
        </FormMessage>
      ) : null}
      {state.assetError ? (
        <FormMessage kind="error" testId="editor-asset-error">
          {state.assetError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="editor-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.conflict ? (
        <div className={styles.conflict} data-testid="editor-conflict">
          <div>
            <strong>保存冲突：已有更新的修订，本次内容未覆盖。</strong>
            <p>{state.conflict}旧版修订仍完整保留，可重新加载后再次编辑。</p>
          </div>
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={state.busy}
            data-testid="editor-reload"
            onClick={state.reload}
          >
            重新加载最新修订
          </button>
        </div>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="editor-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite && state.editor?.initialized ? (
        <p className={styles.readonlyNote} data-testid="editor-readonly-note">
          当前账号为只读成员：可查看历史修订、摘要与片段计划，不能初始化或另存修订。
        </p>
      ) : null}
    </>
  )
}

function EditorStatusBar({ revision, description }: { revision: number | null; description: string }) {
  return (
    <div className={styles.statusBar} data-testid="editor-current-revision" data-revision={revision ?? ''}>
      <span>
        当前最新修订 <strong>{revision ?? '—'}</strong>
      </span>
      <span className={styles.statusDescription}>{description}</span>
    </div>
  )
}

type EditorState = ReturnType<typeof useEditorWorkspace>
type EditorDetail = NonNullable<NonNullable<EditorState['editor']>['active']>

function timelineTools(
  state: EditorState,
  assets: ReturnType<typeof editorAssetOptions>,
  canWrite: boolean,
  latest: boolean,
) {
  if (!canWrite || state.busy || !latest) return undefined
  return { assets, draft: state.draft, insert: state.addReplacement }
}

type ReadyProps = {
  state: EditorState
  latest: EditorDetail
  assetOptions: ReturnType<typeof editorAssetOptions>
  assetsBase: string
  workspaceId: string
  projectId: string
  canWrite: boolean
}

function EditorReadyContent({
  state,
  latest,
  assetOptions,
  assetsBase,
  workspaceId,
  projectId,
  canWrite,
}: ReadyProps) {
  const viewed = state.viewDetail ?? latest
  return (
    <>
      <EditorStatusBar
        revision={state.editor?.currentRevision ?? null}
        description={latest.summary.description}
      />
      <div className={projectStyles.desk}>
        <EditorPreviewPanel
          tools={timelineTools(state, assetOptions, canWrite, viewed.revision === latest.revision)}
          assetsBase={assetsBase}
          detail={viewed}
          latestRevision={state.editor?.currentRevision ?? null}
          canWrite={canWrite}
          busy={state.busy}
          onViewLatest={state.viewLatest}
        />
        <ResizablePanel title="剪辑参数与修订" side="right" defaultWidth={316} minWidth={280} maxWidth={400}>
          <EditorDraftPanel
            state={state}
            assets={assetOptions}
            latestRevision={state.editor?.currentRevision ?? null}
            fps={latest.snapshot.source.fps}
            frameCount={latest.snapshot.source.frameCount}
            canWrite={canWrite}
          />
          <EditorHistoryPanel
            revisions={state.editor?.revisions ?? []}
            activeRevision={viewed.revision}
            busy={state.busy}
            onSelect={state.selectRevision}
          />
        </ResizablePanel>
      </div>
      <EditorSoundPanel
        workspaceId={workspaceId}
        projectId={projectId}
        canWrite={canWrite}
        editorRevision={latest.revision}
        assets={state.assets}
      />
    </>
  )
}

function EditorContent({
  state,
  assetOptions,
  assetsBase,
  workspaceId,
  projectId,
  canWrite,
}: {
  state: EditorState
  assetOptions: ReturnType<typeof editorAssetOptions>
  assetsBase: string
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const editor = state.editor
  if (!editor) return null
  if (!editor.initialized) {
    if (!canWrite) {
      return (
        <p className={styles.note} data-testid="editor-readonly-uninitialized">
          当前账号为只读成员，暂无已初始化的时间线。
        </p>
      )
    }
    return <EditorSetupPanel assets={assetOptions} busy={state.busy} onInitialize={state.initialize} />
  }
  const latest = editor.active
  if (!latest || !(state.viewDetail ?? latest)) return null
  return (
    <EditorReadyContent
      state={state}
      latest={latest}
      assetOptions={assetOptions}
      assetsBase={assetsBase}
      workspaceId={workspaceId}
      projectId={projectId}
      canWrite={canWrite}
    />
  )
}

function viewedRevisionOf(state: EditorState): number | null {
  return state.viewDetail?.revision ?? state.editor?.active?.revision ?? state.editor?.currentRevision ?? null
}

function EditorDeliveryPanels({
  state,
  delivery,
  assetOptions,
  workspaceId,
  projectName,
  canWrite,
}: {
  state: EditorState
  delivery: ReturnType<typeof useEditorDelivery>
  assetOptions: ReturnType<typeof editorAssetOptions>
  workspaceId: string
  projectName: string
  canWrite: boolean
}) {
  if (!state.editor) return null
  const viewedRevision = viewedRevisionOf(state)
  return (
    <>
      <EditorHandoffPanel
        workspaceId={workspaceId}
        projectName={projectName}
        assets={assetOptions}
        state={delivery}
        canWrite={canWrite}
      />
      <EditorExportPanel
        state={delivery}
        canWrite={canWrite}
        targetRevision={viewedRevision}
        editorBusy={state.busy}
      />
    </>
  )
}

export function EditorWorkspace({
  workspaceId,
  projectId,
  projectName,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  projectName: string
  canWrite: boolean
}) {
  const base = editorBasePath(workspaceId, projectId)
  const assetsBase = previewBasePath(workspaceId, 'cy', projectId)
  const state = useEditorWorkspace(base, assetsBase)
  const delivery = useEditorDelivery(base)
  const assetOptions = useMemo(() => editorAssetOptions(state.assets), [state.assets])
  return (
    <div className={styles.page} data-testid="editor-workspace" data-can-write={String(canWrite)}>
      {state.editor && (
        <nav className={projectStyles.steps} aria-label="工程交付">
          <a href="#handoff">工程交接</a>
          <a href="#export">成片与工程导出</a>
        </nav>
      )}
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.loading && !state.editor ? (
        <p className={styles.note} data-testid="editor-loading">
          正在加载工程修订与素材…
        </p>
      ) : null}
      <EditorContent
        state={state}
        assetOptions={assetOptions}
        assetsBase={assetsBase}
        workspaceId={workspaceId}
        projectId={projectId}
        canWrite={canWrite}
      />
      <EditorDeliveryPanels
        state={state}
        delivery={delivery}
        assetOptions={assetOptions}
        workspaceId={workspaceId}
        projectName={projectName}
        canWrite={canWrite}
      />
    </div>
  )
}
