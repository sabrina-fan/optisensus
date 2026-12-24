'use client'

import { formatNumber } from './format.ts'
import type { CanvasLabDocument } from './model.ts'
import type { CanvasTool } from './use-canvas-interactions.ts'
import styles from './CanvasLab.module.css'

export type CanvasToolbarProps = {
  document: CanvasLabDocument
  selectionSize: number
  tool: CanvasTool
  canUndo: boolean
  canRedo: boolean
  canGroup: boolean
  onToolChange: (tool: CanvasTool) => void
  onUndo: () => void
  onRedo: () => void
  onGroup: () => void
  onDelete: () => void
  onReset: () => void
}

type ToolbarButtonProps = {
  testId: string
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
}

function ToolbarButton(props: ToolbarButtonProps) {
  const className = props.active === true ? styles.buttonActive : styles.button
  return (
    <button
      type="button"
      className={className}
      data-testid={props.testId}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  )
}

function CanvasSummary({
  document,
  selectionSize,
  canUndo,
  canRedo,
}: {
  document: CanvasLabDocument
  selectionSize: number
  canUndo: boolean
  canRedo: boolean
}) {
  const groupCount = document.nodes.filter((node) => node.type === 'group').length
  const zoomPercent = Math.round(document.viewport.k * 100)
  return (
    <div
      className={styles.summary}
      data-testid="canvas-summary"
      data-nodes={document.nodes.length}
      data-groups={groupCount}
      data-selected={selectionSize}
      data-can-undo={canUndo ? 'true' : 'false'}
      data-can-redo={canRedo ? 'true' : 'false'}
      data-viewport-x={formatNumber(document.viewport.x)}
      data-viewport-y={formatNumber(document.viewport.y)}
      data-zoom={formatNumber(document.viewport.k)}
    >
      节点 {document.nodes.length} · 分组 {groupCount} · 已选 {selectionSize} · 缩放 {zoomPercent}%
    </div>
  )
}

export function CanvasToolbar(props: CanvasToolbarProps) {
  const { document, selectionSize, tool, canUndo, canRedo, canGroup } = props
  return (
    <section className={styles.toolbar} aria-label="画布工具栏">
      <div className={styles.toolGroup} role="group" aria-label="画布工具">
        <ToolbarButton
          testId="tool-select"
          label="选择"
          active={tool === 'select'}
          onClick={() => props.onToolChange('select')}
        />
        <ToolbarButton
          testId="tool-pan"
          label="平移"
          active={tool === 'pan'}
          onClick={() => props.onToolChange('pan')}
        />
      </div>
      <div className={styles.toolGroup} role="group" aria-label="编辑操作">
        <ToolbarButton testId="undo-button" label="撤销" disabled={!canUndo} onClick={props.onUndo} />
        <ToolbarButton testId="redo-button" label="重做" disabled={!canRedo} onClick={props.onRedo} />
        <ToolbarButton testId="group-button" label="分组" disabled={!canGroup} onClick={props.onGroup} />
        <ToolbarButton
          testId="delete-button"
          label="删除"
          disabled={selectionSize === 0}
          onClick={props.onDelete}
        />
        <ToolbarButton testId="reset-button" label="重置示例" onClick={props.onReset} />
      </div>
      <CanvasSummary document={document} selectionSize={selectionSize} canUndo={canUndo} canRedo={canRedo} />
    </section>
  )
}
