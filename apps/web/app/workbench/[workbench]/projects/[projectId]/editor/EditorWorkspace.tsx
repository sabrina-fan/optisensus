'use client'

import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import { soundBasePath } from '../../../../../../lib/sound-client.ts'
import { useEditorPreview } from './use-editor-preview.ts'
import { useEditorSound } from './use-editor-sound.ts'
import { PreviewHandoffs } from './EditorTimeline.tsx'
import { SoundPlayhead } from './EditorSoundTrack.tsx'
import room from './room.module.css'
import { FormMessage, ResizablePanel } from '@optisensus/ui'
import { useMemo } from 'react'
import { editorBasePath } from '../../../../../../lib/editor-client.ts'
import { editorAssetOptions } from '../../../../../../lib/editor-model.ts'
import { previewBasePath } from '../../../../../../lib/preview-client.ts'
import { EditorDraftPanel } from './EditorDraftPanel.tsx'
import { EditorExportPanel } from './EditorExportPanel.tsx'
import { EditorHandoffPanel } from './EditorHandoffPanel.tsx'
import { EditorHistoryPanel } from './EditorHistoryPanel.tsx'
import { EditorInspection, EditorPreviewPanel } from './EditorPreviewPanel.tsx'
import { EditorSetupPanel, ReplacementPicker, usePickerOptions } from './EditorSetupPanel.tsx'
import { EditorSoundPanel } from './EditorSoundPanel.tsx'
import { useEditorDelivery } from './use-editor-delivery.ts'
import { useEditorWorkspace } from './use-editor-workspace.ts'
import styles from './editor.module.css'

function focusError(node: HTMLDivElement | null) {
  node?.focus({ preventScroll: true })
  node?.scrollIntoView({ block: 'center' })
}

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
        <div tabIndex={-1} ref={focusError}>
          <FormMessage kind="error" testId="editor-error">
            {state.error}
          </FormMessage>
        </div>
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
            onClick={() => void state.reload()}
          >
            重新加载最新修订
          </button>
        </div>
      ) : null}
      {!canWrite && state.editor?.initialized ? (
        <p className={styles.readonlyNote} data-testid="editor-readonly-note">
          只读 · 可查看修订、片段计划和交接记录。
        </p>
      ) : null}
    </>
  )
}

function EditorStatusBar({ revision }: { revision: number | null }) {
  return (
    <span data-testid="editor-current-revision" data-revision={revision ?? ''}>
      {revision === null ? (
        '新工程'
      ) : (
        <>
          最新修订 <strong>{revision}</strong>
        </>
      )}
    </span>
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
  const preview = useEditorPreview(assetsBase, viewed, canWrite)
  const sound = useEditorSound(soundBasePath(workspaceId, projectId), latest.revision)
  return (
    <SoundPlayhead preview={preview} detail={viewed} sound={sound}>
      <EditorPreviewPanel
        preview={preview}
        tools={timelineTools(
          state,
          assetOptions,
          canWrite,
          viewed.revision === (state.copyRevision ?? latest.revision),
        )}
        assetsBase={assetsBase}
        detail={viewed}
        latestRevision={state.editor?.currentRevision ?? null}
        canWrite={canWrite}
        busy={state.busy}
        onViewLatest={state.viewLatest}
      >
        <ResizablePanel title="剪辑参数与修订" side="right" defaultWidth={268} minWidth={228} maxWidth={360}>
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
      </EditorPreviewPanel>
      <EditorInspection detail={viewed} />
      <EditorSoundPanel
        state={sound}
        workspaceId={workspaceId}
        projectId={projectId}
        canWrite={canWrite}
        editorRevision={latest.revision}
        assets={state.assets}
      />
    </SoundPlayhead>
  )
}

function EditorContent({
  state,
  assetOptions: options,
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
  const { assetOptions, remember } = usePickerOptions(options)
  const editor = state.editor
  if (!editor) return null
  if (!editor.initialized) {
    if (!canWrite) {
      return (
        <section className={room.empty} data-testid="editor-readonly-uninitialized">
          <h2>尚无可查看的修订</h2>
          <p>当前为只读。可浏览项目素材或查看下方的交接记录。</p>
          <a className="os-button" href={cyProjectLink(workspaceId, projectId, 'library') + '#library-items'}>
            查看素材库
          </a>
        </section>
      )
    }
    return (
      <EditorSetupPanel
        workspaceId={workspaceId}
        projectId={projectId}
        remember={remember}
        library={cyProjectLink(workspaceId, projectId, 'library')}
        assetsBase={assetsBase}
        assets={assetOptions}
        busy={state.busy}
        onInitialize={state.initialize}
      />
    )
  }
  const latest = editor.active
  if (!latest || !(state.viewDetail ?? latest)) return null
  return (
    <>
      {canWrite && <ReplacementPicker {...{ state, workspaceId, projectId, remember }} />}
      <EditorReadyContent
        state={state}
        latest={latest}
        assetOptions={assetOptions}
        assetsBase={assetsBase}
        workspaceId={workspaceId}
        projectId={projectId}
        canWrite={canWrite}
      />
    </>
  )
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
        viewed={state.viewDetail ?? state.editor.active}
        editorBusy={state.busy}
      />
    </>
  )
}

type WorkspaceProps = {
  workspaceId: string
  projectId: string
  projectName: string
  projectVersion: number
  canWrite: boolean
}

export function EditorWorkspace(props: WorkspaceProps) {
  return <ProjectEditor key={editorBasePath(props.workspaceId, props.projectId)} {...props} />
}

function ProjectEditor({ workspaceId, projectId, projectName, projectVersion, canWrite }: WorkspaceProps) {
  const base = editorBasePath(workspaceId, projectId)
  const assetsBase = previewBasePath(workspaceId, 'cy', projectId)
  const state = useEditorWorkspace(base, assetsBase, projectVersion)
  const delivery = useEditorDelivery(base)
  const assetOptions = useMemo(() => editorAssetOptions(state.assets), [state.assets])
  return (
    <div className={room.workspace} data-testid="editor-workspace" data-can-write={String(canWrite)}>
      <EditorActions canWrite={canWrite} state={state} workspaceId={workspaceId} projectId={projectId} />
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.loading && !state.editor ? (
        <p className={styles.note} data-testid="editor-loading">
          正在加载工程修订与素材…
        </p>
      ) : null}
      <PreviewHandoffs.Provider value={delivery.handoffs}>
        <EditorContent
          state={state}
          assetOptions={assetOptions}
          assetsBase={assetsBase}
          workspaceId={workspaceId}
          projectId={projectId}
          canWrite={canWrite}
        />
      </PreviewHandoffs.Provider>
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

function EditorActions({
  canWrite,
  state,
  workspaceId,
  projectId,
}: Pick<ReadyProps, 'state' | 'workspaceId' | 'projectId' | 'canWrite'>) {
  if (!state.editor) return null
  return (
    <nav className={room.actions} aria-label="工程交付" id="cut" tabIndex={-1}>
      <EditorStatusBar revision={state.editor.currentRevision} />
      {state.notice && (
        <span className={room.saved} role="status" data-testid="editor-notice">
          {state.notice}
        </span>
      )}
      {state.editor.initialized && (
        <>
          <a
            target="_blank"
            rel="noopener"
            aria-label={canWrite ? '素材库选镜' : '浏览素材库'}
            href={
              cyProjectLink(workspaceId, projectId, 'library') +
              (canWrite ? '#auto-select' : '#library-items')
            }
          >
            {canWrite ? (
              <>
                <span>素材库</span>选镜
              </>
            ) : (
              '素材库'
            )}
          </a>
          <a href="#project-sound" aria-label="音效与配乐">
            音效<span>与配乐</span>
          </a>
        </>
      )}
      <DeliveryLinks canWrite={canWrite} />
    </nav>
  )
}

function DeliveryLinks({ canWrite }: { canWrite: boolean }) {
  return (
    <>
      <a href="#handoff" aria-label={canWrite ? '工程交接' : '交接记录'}>
        {canWrite ? (
          <>
            <span>工程</span>交接
          </>
        ) : (
          '交接记录'
        )}
      </a>
      <a href="#export" aria-label={canWrite ? '成片与工程导出' : '导出记录'}>
        {canWrite ? (
          <>
            <span>成片与工程</span>导出
          </>
        ) : (
          '导出记录'
        )}
      </a>
    </>
  )
}
