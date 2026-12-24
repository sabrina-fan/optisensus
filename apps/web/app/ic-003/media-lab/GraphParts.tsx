'use client'

import { metadataSummary, type PortOption } from './graph-actions.ts'
import type { LabDocument, LabNode } from './model.ts'
import type { PanelFeedback } from './AudioTrimParts.tsx'
import styles from './MediaLab.module.css'

export function PortSelect(props: {
  label: string
  value: string
  testId: string
  options: PortOption[]
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>{props.label}</span>
      <select
        className={styles.select}
        data-testid={props.testId}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function GraphConnectionForm(props: {
  fromValue: string
  toValue: string
  sourceOptions: PortOption[]
  targetOptions: PortOption[]
  feedback: PanelFeedback
  onFromChange: (value: string) => void
  onToChange: (value: string) => void
  onConnect: () => void
}) {
  return (
    <>
      <div className={styles.row}>
        <PortSelect
          label="起点输出"
          value={props.fromValue}
          testId="graph-from"
          options={props.sourceOptions}
          onChange={props.onFromChange}
        />
        <span aria-hidden="true">→</span>
        <PortSelect
          label="终点输入"
          value={props.toValue}
          testId="graph-to"
          options={props.targetOptions}
          onChange={props.onToChange}
        />
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="graph-connect"
          onClick={props.onConnect}
        >
          建立连线
        </button>
      </div>
      <p className={styles.status} data-testid="graph-connect-message" data-state={props.feedback.state}>
        {props.feedback.text}
      </p>
    </>
  )
}

function NodeCard(props: { node: LabNode; splitting: boolean; onDelete: () => void; onSplit: () => void }) {
  const { node } = props
  return (
    <li className={styles.card} data-testid={`graph-node-${node.id}`}>
      <div className={styles.cardTop}>
        <strong>
          {node.title} <span className={styles.badge}>{node.type}</span>{' '}
          <span className={styles.mono}>{node.id}</span>
        </strong>
        <div className={styles.cardActions}>
          {node.type === 'video' ? (
            <button
              type="button"
              className={styles.button}
              data-testid={`graph-split-${node.id}`}
              disabled={props.splitting}
              onClick={props.onSplit}
            >
              {props.splitting ? '分离中…' : '分离音轨'}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.dangerButton}
            data-testid={`graph-delete-${node.id}`}
            onClick={props.onDelete}
          >
            删除节点
          </button>
        </div>
      </div>
      <div className={styles.muted}>
        {node.ports.map((port) => `${port.id}:${port.mediaType}`).join(' / ') || '无端口'}
        {metadataSummary(node) ? ` · ${metadataSummary(node)}` : ''}
      </div>
    </li>
  )
}

export function GraphNodeList(props: {
  document: LabDocument
  splitting: boolean
  splitFeedback: PanelFeedback
  onDelete: (nodeId: string) => void
  onSplit: (source: LabNode) => void
}) {
  return (
    <div>
      <h3 className={styles.muted}>节点</h3>
      <ul className={styles.cardList}>
        {props.document.nodes.map((node) => (
          <NodeCard
            key={node.id}
            node={node}
            splitting={props.splitting}
            onDelete={() => props.onDelete(node.id)}
            onSplit={() => props.onSplit(node)}
          />
        ))}
      </ul>
      <p className={styles.status} data-testid="graph-split-result" data-state={props.splitFeedback.state}>
        {props.splitFeedback.text}
      </p>
    </div>
  )
}

export function GraphEdgeMediaLists(props: { document: LabDocument }) {
  return (
    <div>
      <h3 className={styles.muted}>连线</h3>
      <ul className={styles.cardList}>
        {props.document.edges.length === 0 ? (
          <li className={styles.muted}>暂无连线</li>
        ) : (
          props.document.edges.map((edge) => (
            <li key={edge.id} className={styles.card} data-testid={`graph-edge-${edge.id}`}>
              <span className={styles.mono}>{edge.id}</span> {edge.fromNodeId}:{edge.fromPortId} →{' '}
              {edge.toNodeId}:{edge.toPortId}
            </li>
          ))
        )}
      </ul>
      <h3 className={styles.muted}>媒体引用</h3>
      <ul className={styles.cardList}>
        {props.document.media.map((entry) => (
          <li key={entry.storageKey} className={styles.card} data-testid={`graph-media-${entry.storageKey}`}>
            <span className={styles.mono}>{entry.storageKey}</span> · {entry.mimeType} · {entry.bytes} 字节 ·{' '}
            {entry.path}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function GraphDeleteFeedback(props: { feedback: PanelFeedback }) {
  return (
    <p className={styles.status} data-testid="graph-delete-result" data-state={props.feedback.state}>
      {props.feedback.text}
    </p>
  )
}
