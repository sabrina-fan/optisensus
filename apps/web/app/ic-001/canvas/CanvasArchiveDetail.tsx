import { StateView } from '@optisensus/ui'
import { CanvasDirectors } from '../../ic-005/director-lab/CanvasDirectors.tsx'
import { CanvasMaskPanel } from './CanvasMaskPanel.tsx'
import { CanvasNodeGeneration } from './canvas-node-generation.tsx'
import type { CanvasBackgroundMode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import {
  BACKGROUND_LABELS,
  BACKGROUND_OPTIONS,
  groupsOf,
  type ActionState,
  type BusyState,
  type CanvasProjectOption,
} from './canvas-archive-model.ts'
import type { CanvasEditor } from './use-canvas-editor.ts'
import type { CanvasExport } from './use-canvas-export.ts'
import type { CanvasFrame } from './use-canvas-frame.ts'
import { CanvasDepthPanel } from './CanvasDepthPanel.tsx'
import { BoardDerivePanel } from './BoardDerive.tsx'
import { CanvasFramePanel } from './CanvasFramePanel.tsx'
import { EdgesSection, GroupsSection, MediaSection, NodesSection } from './CanvasArchiveSections.tsx'
import styles from './CanvasArchive.module.css'

function CanvasDetailHeading({ canvas }: { canvas: CanvasProject }) {
  const document = canvas.document
  const nodes = document.nodes
  return (
    <>
      <div className={styles.detailHeader}>
        <div>
          <p className={styles.eyebrow}>画布项目</p>
          <h2 data-testid="canvas-detail-name">{canvas.name}</h2>
        </div>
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
      <p className={styles.metaLine}>
        <span className={styles.mono}>ID：{canvas.id}</span>
        <span>创建：{canvas.createdAt}</span>
        <span>更新：{canvas.updatedAt}</span>
      </p>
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
          type="button"
          className={styles.button}
          data-testid="canvas-rename-button"
          onClick={() => void editor.handleRename()}
          disabled={!canWrite || busy !== null || editor.nameDraft.trim() === canvas.name}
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
  return (
    <div className={styles.fieldGroup}>
      <label htmlFor="canvas-viewport-k">视口缩放 k</label>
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
          type="button"
          className={styles.primaryButton}
          data-testid="canvas-save-button"
          onClick={() => void editor.handleSave()}
          disabled={!canWrite || busy !== null}
        >
          保存画布文档
        </button>
      </div>
    </div>
  )
}

function CanvasExportRow({ busy, exported }: { busy: BusyState; exported: CanvasExport }) {
  return (
    <div className={styles.exportRow}>
      <button
        type="button"
        className={styles.button}
        data-testid="archive-export-button"
        onClick={() => void exported.handleExport()}
        disabled={busy !== null}
      >
        {busy === 'export' ? '正在导出…' : '导出画布归档'}
      </button>
      <p
        className={styles.status}
        data-testid="archive-export-status"
        data-state={exported.exportStatus.state}
      >
        {exported.exportStatus.message || '导出 ZIP 包含 projects.json 与全部媒体。'}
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
  const groups = groupsOf(nodes)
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
        {actionState.message || '编辑画布名称、视口缩放或背景后保存，版本随写入递增。'}
      </p>
      <CanvasExportRow busy={busy} exported={exported} />
      <CanvasDirectors key={JSON.stringify([props.workspaceId, canvas.id, canvas.version])} {...generation} />
      <CanvasMaskPanel key={'mask-' + canvas.id + '-' + canvas.version} {...generation} />
      <CanvasNodeGeneration key={JSON.stringify([canvas.id, canvas.version])} {...generation} />
      <BoardDerivePanel key={canvas.id} nodes={nodes} />
      <CanvasFramePanel canvas={canvas} canWrite={canWrite} busy={busy} frame={frame} />
      <CanvasDepthPanel
        workspaceId={props.workspaceId}
        canvas={canvas}
        canWrite={canWrite}
        projects={props.projects}
        onSettled={props.onDepthSettled}
      />
      <div className={styles.viewGrid}>
        <GroupsSection groups={groups} />
        <EdgesSection edges={document.edges} />
        <MediaSection media={document.media} />
      </div>
      <NodesSection nodes={nodes} />
    </section>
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
  if (!canvas) {
    return (
      <section className={styles.panel} data-testid="canvas-detail-empty">
        <h2>开始创作</h2>
        <p className={styles.muted}>
          {rest.canWrite ? '新建空白画布，或从左侧导入 ZIP 归档。' : '在画布列表中选择要查看的作品。'}
        </p>
      </section>
    )
  }
  return (
    <CanvasDetailPanel
      canvas={canvas}
      workspaceId={rest.workspaceId}
      projects={rest.projects}
      onDepthSettled={rest.onDepthSettled}
      canWrite={rest.canWrite}
      busy={rest.busy}
      actionState={rest.actionState}
      editor={rest.editor}
      exported={rest.exported}
      frame={rest.frame}
    />
  )
}
