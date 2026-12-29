'use client'

import { useState } from 'react'

import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import {
  CHANGE_STATUS_LABELS,
  documentNodeLines,
  formatTime,
  type AssistantChange,
  type AssistantChangeDetail,
} from './assistant-types.ts'
import { useChangePanelState } from './use-change-panel.ts'
import styles from './AssistantLab.module.css'

type Props = {
  workspaceId: string
  canvasId: string
  canWrite: boolean
  refreshKey: number
  onApplied: (canvas: CanvasProject, nodeId?: string) => void
  onMutated: () => void
  embedded?: boolean | undefined
}

function previewSummary(preview: AssistantChange['preview']): string {
  const parts = [
    preview.addedNodeIds.length > 0 ? `新增节点 ${preview.addedNodeIds.join('、')}` : '',
    preview.updatedNodeIds.length > 0 ? `更新 ${preview.updatedNodeIds.join('、')}` : '',
    preview.removedNodeIds.length > 0 ? `删除节点 ${preview.removedNodeIds.join('、')}` : '',
    preview.addedEdgeIds.length > 0 ? `新增连线 ${preview.addedEdgeIds.join('、')}` : '',
    preview.removedEdgeIds.length > 0 ? `删除连线 ${preview.removedEdgeIds.join('、')}` : '',
  ].filter((item) => item.length > 0)
  return parts.length === 0 ? '无变化' : parts.join('；')
}

function ChangeList(props: {
  changes: readonly AssistantChange[]
  selectedId: string
  onSelect: (changeId: string) => void
}) {
  if (props.changes.length === 0) {
    return (
      <p className={styles.hint} data-testid="change-empty">
        当前画布没有助手变更记录。
      </p>
    )
  }
  return (
    <ul className={styles.cardList} data-testid="change-list">
      {props.changes.map((change) => (
        <li
          key={change.id}
          className={styles.card}
          data-testid={`change-row-${change.id}`}
          data-status={change.status}
          data-selected={String(change.id === props.selectedId)}
        >
          <button
            type="button"
            className={styles.cardButton}
            data-testid={`change-pick-${change.id}`}
            onClick={() => props.onSelect(change.id)}
          >
            <div className={styles.row}>
              <span className={styles.badge} data-status={change.status}>
                {CHANGE_STATUS_LABELS[change.status]}
              </span>
              <span className={styles.mono}>{change.id}</span>
              <span className={styles.muted}>基准 v{change.baseVersion}</span>
            </div>
            <div>{change.summary}</div>
            <div className={styles.muted}>{previewSummary(change.preview)}</div>
          </button>
        </li>
      ))}
    </ul>
  )
}

function ChangeDetailHeader({ detail }: { detail: AssistantChangeDetail }) {
  return (
    <>
      <div className={styles.row}>
        <span className={styles.badge} data-status={detail.status}>
          {CHANGE_STATUS_LABELS[detail.status]}
        </span>
        <strong data-testid="change-summary">{detail.summary}</strong>
      </div>
      <div className={styles.muted} data-testid="change-version">
        基准 v{detail.baseVersion} · 应用版本{' '}
        {detail.appliedVersion === null ? '—' : `v${detail.appliedVersion}`} · 确认{' '}
        {formatTime(detail.confirmedAt)} · 撤销 {formatTime(detail.undoneAt)}
      </div>
      <div className={styles.muted} data-testid="change-preview">
        差异预览：{previewSummary(detail.preview)}
      </div>
    </>
  )
}

function ChangeOperations({ detail }: { detail: AssistantChangeDetail }) {
  return (
    <>
      <h3 className={styles.muted}>结构化操作</h3>
      <ul className={styles.list} data-testid="change-operations">
        {detail.operations.map((operation, index) => (
          <li key={`${operation.tool}-${index}`}>
            {operation.tool} · {operation.kind === 'read' ? '读取' : '写入'} · 目标{' '}
            {operation.targetIds.join('、') || '—'} · {operation.summary}
          </li>
        ))}
      </ul>
    </>
  )
}

function DocumentColumn({ label, testId, lines }: { label: string; testId: string; lines: string[] }) {
  return (
    <div>
      <h3 className={styles.muted}>{label}</h3>
      <ul className={styles.list} data-testid={testId}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

function ChangeDocuments({ detail }: { detail: AssistantChangeDetail }) {
  return (
    <div className={styles.columns}>
      <DocumentColumn
        label="确认前"
        testId="change-before"
        lines={documentNodeLines(detail.beforeDocument)}
      />
      <DocumentColumn label="确认后" testId="change-after" lines={documentNodeLines(detail.afterDocument)} />
    </div>
  )
}

function ChangeDetailActions(props: {
  detail: AssistantChangeDetail
  busy: boolean
  canWrite: boolean
  onConfirm: (adoptTitle: boolean) => void
  onReject: () => void
  onUndo: () => void
}) {
  const [adopt, setAdopt] = useState(false)
  const title = props.detail.operations.find((op) => op.suggestedProjectTitle)?.suggestedProjectTitle
  const pendingDisabled = props.busy || !props.canWrite || props.detail.status !== 'pending'
  const undoDisabled = props.busy || !props.canWrite || props.detail.status !== 'applied'
  return (
    <div className={styles.row}>
      {title && props.detail.status === 'pending' ? (
        <label>
          <input
            type="checkbox"
            disabled={pendingDisabled}
            checked={adopt}
            onChange={(event) => setAdopt(event.target.checked)}
          />
          采用画布名「{title}」
        </label>
      ) : null}
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="change-confirm"
        disabled={pendingDisabled}
        onClick={() => props.onConfirm(!!title && adopt)}
      >
        确认应用
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="change-reject"
        disabled={pendingDisabled}
        onClick={props.onReject}
      >
        拒绝
      </button>
      <button
        type="button"
        className={styles.dangerButton}
        data-testid="change-undo"
        disabled={undoDisabled}
        onClick={props.onUndo}
      >
        撤销应用
      </button>
    </div>
  )
}

function ChangeDetailCard(props: {
  detail: AssistantChangeDetail
  busy: boolean
  canWrite: boolean
  onConfirm: (adoptTitle: boolean) => void
  onReject: () => void
  onUndo: () => void
}) {
  const { detail } = props
  return (
    <div
      className={styles.card}
      data-testid="change-detail"
      data-change-id={detail.id}
      data-status={detail.status}
    >
      <ChangeDetailHeader detail={detail} />
      <ChangeOperations detail={detail} />
      <ChangeDocuments detail={detail} />
      <ChangeDetailActions
        detail={detail}
        busy={props.busy}
        canWrite={props.canWrite}
        onConfirm={props.onConfirm}
        onReject={props.onReject}
        onUndo={props.onUndo}
      />
    </div>
  )
}

export function ChangePanel(props: Props) {
  const state = useChangePanelState({
    workspaceId: props.workspaceId,
    canvasId: props.canvasId,
    refreshKey: props.refreshKey,
    onApplied: props.onApplied,
    onMutated: props.onMutated,
  })
  if (!props.canvasId) return null
  return (
    <section className={styles.panel} data-testid="assistant-change-panel">
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>{props.embedded ? '变更确认' : '4. 变更确认、撤销与版本'}</h2>
        <span className={styles.muted}>
          {props.embedded ? '确认后才写入画布' : '写操作先落库为 pending，人工确认后才推进画布版本'}
        </span>
      </div>
      <p className={styles.hint}>
        {props.embedded
          ? '确认前不会改动画布。若画布已被其他保存推进，本次确认会提示冲突并保留待确认记录。'
          : '确认时服务端重新校验授权仍有效与画布版本一致；画布被其他保存推进后确认会返回冲突并保留待确认记录。'}
      </p>
      {state.notice ? (
        <p className={styles.status} data-state={state.notice.state} data-testid="change-message">
          {state.notice.message}
        </p>
      ) : null}
      <div className={styles.columns}>
        <div>
          <h3 className={styles.muted}>变更历史</h3>
          <ChangeList changes={state.changes} selectedId={state.selectedId} onSelect={state.selectChange} />
        </div>
        <div>
          <h3 className={styles.muted}>变更详情</h3>
          {state.detail ? (
            <ChangeDetailCard
              key={state.detail.id}
              detail={state.detail}
              busy={state.busy}
              canWrite={props.canWrite}
              onConfirm={(adopt) => state.runAction('confirm', adopt)}
              onReject={() => state.runAction('reject')}
              onUndo={() => state.runAction('undo')}
            />
          ) : (
            <p className={styles.hint} data-testid="change-detail-empty">
              选择一条变更查看前后快照与操作。
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
