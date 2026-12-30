import { StateView } from '@optisensus/ui'
import { lazy, Suspense, useState } from 'react'
import { CanvasDirectors } from '../../ic-005/director-lab/CanvasDirectors.tsx'
import { CanvasMaskPanel } from './CanvasMaskPanel.tsx'
import { CanvasNodeGeneration } from './canvas-node-generation.tsx'
import type { CanvasBackgroundMode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import {
  BACKGROUND_LABELS,
  BACKGROUND_OPTIONS,
  groupsOf,
  IDLE_EXPORT_STATUS,
  type ActionState,
  type BusyState,
  type CanvasProjectOption,
} from './canvas-archive-model.ts'
import { useCanvasActionButton } from './CanvasArchiveControl.tsx'
import type { CanvasEditor } from './use-canvas-editor.ts'
import type { CanvasExport } from './use-canvas-export.ts'
import type { CanvasFrame } from './use-canvas-frame.ts'
import { CanvasDepthPanel } from './CanvasDepthPanel.tsx'
import { BoardDerivePanel } from './BoardDerive.tsx'
import { CanvasFramePanel } from './CanvasFramePanel.tsx'
import { EdgesSection, GroupsSection, MediaSection, NodesSection } from './CanvasArchiveSections.tsx'
import styles from './CanvasArchive.module.css'

const VoiceClonePanel = lazy(() => import('./VoiceClonePanel.tsx'))

function VoiceCloneEntry(props: {
  workspaceId: string
  projects: readonly CanvasProjectOption[]
  canvas: CanvasProject
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className={styles.subPanel} aria-label="授权音色复刻">
      <button type="button" aria-expanded={open} className={styles.button} onClick={() => setOpen(!open)}>
        授权音色复刻
      </button>
      {open && (
        <Suspense fallback={<p role="status">正在打开音色复刻…</p>}>
          <VoiceClonePanel {...props} />
        </Suspense>
      )}
    </section>
  )
}

function CanvasDetailHeading({ canvas }: { canvas: CanvasProject }) {
  const document = canvas.document
  const nodes = document.nodes
  return (
    <>
      <div className={styles.detailHeader}>
        <h2 data-testid="canvas-detail-name">{canvas.name}</h2>
        <span
          className={styles.versionBadge}
          data-testid="canvas-version"
          data-version={String(canvas.version)}
        >
          v{canvas.version}
        </span>
      </div>
      <dl className={styles.counts}>
        <div>
          <dt>节点</dt>
          <dd data-testid="canvas-node-count">{nodes.length}</dd>
        </div>
        <div>
          <dt>连线</dt>
          <dd data-testid="canvas-edge-count">{document.edges.length}</dd>
        </div>
        <div>
          <dt>媒体</dt>
          <dd data-testid="canvas-media-count">{document.media.length}</dd>
        </div>
      </dl>
      <details className={styles.metadata}>
        <summary>画布信息</summary>
        <p className={styles.metaLine}>
          <span className={styles.mono}>ID：{canvas.id}</span>
          <span>创建：{canvas.createdAt}</span>
          <span>更新：{canvas.updatedAt}</span>
        </p>
      </details>
    </>
  )
}

function CanvasNameField({
  canvas,
  canWrite,
  busy,
  editor,
}: {
  canvas: CanvasProject
  canWrite: boolean
  busy: BusyState
  editor: CanvasEditor
}) {
  const disabled = !canWrite || busy !== null || editor.nameDraft.trim() === canvas.name
  const renameAction = useCanvasActionButton(editor.handleRename, disabled)
  return (
    <div className={styles.fieldGroup}>
      <label htmlFor="canvas-name-input">画布名称</label>
      <div className={styles.inlineControls}>
        <input
          id="canvas-name-input"
          className={styles.input}
          data-testid="canvas-name-input"
          value={editor.nameDraft}
          onChange={(event) => editor.setNameDraft(event.target.value)}
          disabled={!canWrite || busy !== null}
        />
        <button
          ref={renameAction.buttonRef}
          type="button"
          className={styles.button}
          data-testid="canvas-rename-button"
          onClick={renameAction.onClick}
          disabled={disabled}
        >
          重命名
        </button>
      </div>
    </div>
  )
}

function CanvasViewportField({
  canWrite,
  busy,
  editor,
}: {
  canWrite: boolean
  busy: BusyState
  editor: CanvasEditor
}) {
  const disabled = !canWrite || busy !== null
  const saveAction = useCanvasActionButton(editor.handleSave, disabled)
  return (
    <div className={styles.fieldGroup}>
      <label htmlFor="canvas-viewport-k">缩放倍数</label>
      <div className={styles.inlineControls}>
        <input
          id="canvas-viewport-k"
          className={styles.numberInput}
          data-testid="canvas-viewport-k"
          type="number"
          step="0.01"
          min="0.01"
          value={editor.viewportKDraft}
          onChange={(event) => editor.setViewportKDraft(event.target.value)}
          disabled={!canWrite || busy !== null}
        />
        <label className={styles.inlineLabel} htmlFor="canvas-background-mode">
          背景
        </label>
        <select
          id="canvas-background-mode"
          className={styles.select}
          data-testid="canvas-background-mode"
          value={editor.backgroundDraft}
          onChange={(event) => editor.setBackgroundDraft(event.target.value as CanvasBackgroundMode)}
          disabled={!canWrite || busy !== null}
        >
          {BACKGROUND_OPTIONS.map((mode) => (
            <option key={mode} value={mode}>
              {BACKGROUND_LABELS[mode]}
            </option>
          ))}
        </select>
        <button
          ref={saveAction.buttonRef}
          type="button"
          className={styles.primaryButton}
          data-testid="canvas-save-button"
          onClick={saveAction.onClick}
          disabled={disabled}
        >
          保存画布文档
        </button>
      </div>
    </div>
  )
}

function CanvasExportRow({
  canvasId,
  busy,
  exported,
}: {
  canvasId: string
  busy: BusyState
  exported: CanvasExport
}) {
  const [receiptOwner, setReceiptOwner] = useState<string | null>(null)
  const disabled = busy !== null
  const exportAction = useCanvasActionButton(async () => {
    setReceiptOwner(canvasId)
    await exported.handleExport()
  }, disabled)
  const status = receiptOwner === canvasId ? exported.exportStatus : IDLE_EXPORT_STATUS
  return (
    <div className={styles.exportRow}>
      <button
        ref={exportAction.buttonRef}
        type="button"
        className={styles.button}
        data-testid="archive-export-button"
        onClick={exportAction.onClick}
        disabled={disabled}
      >
        {busy === 'export' ? '正在导出…' : '导出画布归档'}
      </button>
      <p className={styles.status} data-testid="archive-export-status" data-state={status.state}>
        {status.message}
      </p>
    </div>
  )
}

function CanvasDetailPanel(props: {
  canvas: CanvasProject
  workspaceId: string
  projects: readonly CanvasProjectOption[]
  onDepthSettled: () => void | Promise<void>
  canWrite: boolean
  busy: BusyState
  actionState: ActionState
  editor: CanvasEditor
  exported: CanvasExport
  frame: CanvasFrame
}) {
  const { canvas, canWrite, busy, actionState, editor, exported, frame } = props
  const document = canvas.document
  const nodes = document.nodes
  const generation = {
    workspaceId: props.workspaceId,
    canvas,
    projects: props.projects,
    disabled: !canWrite || busy !== null,
    onSaved: props.onDepthSettled,
  }
  return (
    <section
      className={styles.panel}
      data-testid="canvas-detail"
      data-canvas-id={canvas.id}
      data-version={String(canvas.version)}
    >
      <CanvasDetailHeading canvas={canvas} />
      <div className={styles.editGrid}>
        <CanvasNameField canvas={canvas} canWrite={canWrite} busy={busy} editor={editor} />
        <CanvasViewportField canWrite={canWrite} busy={busy} editor={editor} />
      </div>
      <p className={styles.status} data-testid="canvas-action-status" data-state={actionState.state}>
        {actionState.message}
      </p>
      <CanvasExportRow canvasId={canvas.id} busy={busy} exported={exported} />
      <CanvasDirectors key={JSON.stringify([props.workspaceId, canvas.id, canvas.version])} {...generation} />
      <CanvasMaskPanel key={'mask-' + canvas.id + '-' + canvas.version} {...generation} />
      <CanvasNodeGeneration key={JSON.stringify([props.workspaceId, canvas.id])} {...generation} />
      {canWrite && (
        <VoiceCloneEntry
          key={JSON.stringify([props.workspaceId, canvas.id, canvas.version])}
          {...generation}
        />
      )}
      <BoardDerivePanel key={canvas.id} nodes={nodes} />
      <CanvasFramePanel canvas={canvas} canWrite={canWrite} busy={busy} frame={frame} />
      <CanvasDepthPanel
        workspaceId={props.workspaceId}
        canvas={canvas}
        canWrite={canWrite}
        projects={props.projects}
        onSettled={props.onDepthSettled}
      />
      <CanvasInventory document={canvas.document} />
    </section>
  )
}

function CanvasInventory({ document }: { document: CanvasProject['document'] }) {
  const { nodes } = document
  const groups = groupsOf(nodes)
  return (
    <details className={styles.inventory}>
      <summary>节点、连线与媒体明细</summary>
      <div className={styles.viewGrid}>
        <GroupsSection groups={groups} />
        <EdgesSection edges={document.edges} />
        <MediaSection media={document.media} />
      </div>
      <NodesSection nodes={nodes} />
    </details>
  )
}

export function CanvasDetailArea(props: {
  detailLoading: boolean
  canvas: CanvasProject | null
  workspaceId: string
  projects: readonly CanvasProjectOption[]
  onDepthSettled: () => void | Promise<void>
  canWrite: boolean
  busy: BusyState
  actionState: ActionState
  editor: CanvasEditor
  exported: CanvasExport
  frame: CanvasFrame
}) {
  const { detailLoading, canvas, ...rest } = props
  if (detailLoading) {
    return (
      <section className={styles.panel} data-testid="canvas-detail-loading">
        <StateView kind="loading" title="正在打开画布…" />
      </section>
    )
  }
  if (!canvas) return <CanvasStart canWrite={rest.canWrite} />
  return <CanvasDetailPanel key={canvas.id} canvas={canvas} {...rest} />
}

function CanvasStart({ canWrite }: { canWrite: boolean }) {
  return (
    <section className={styles.panel} data-testid="canvas-detail-empty">
      <svg
        className={styles.sketch}
        viewBox="0 0 216 130"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M66 39C111 39 85 75 129 75M66 105C112 105 91 75 129 75" />
        <g fill="var(--os-color-surface)">
          <rect x="4" y="15" width="62" height="48" rx="7" />
          <rect x="4" y="86" width="62" height="38" rx="7" />
          <rect x="129" y="44" width="83" height="62" rx="7" />
        </g>
        <path d="M14 53l15-17 12 11 7-6 9 12H14Z" fill="var(--os-color-accent-soft)" />
        <circle cx="45" cy="29" r="4" />
        <path d="M16 100h35m-35 10h21M164 65v20l17-10Z" />
        <g fill="currentColor">
          <circle cx="66" cy="39" r="2" />
          <circle cx="66" cy="105" r="2" />
          <circle cx="129" cy="75" r="2" />
        </g>
      </svg>
      <h2>{canWrite ? '开始创作' : '选择画布'}</h2>
      <p className={styles.muted}>{canWrite ? '在画布上连接文字、图片、音频和视频' : '从列表打开已有作品'}</p>
    </section>
  )
}
