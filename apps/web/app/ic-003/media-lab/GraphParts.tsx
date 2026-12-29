'use client'

import { metadataSummary, type PortOption } from './graph-actions.ts'
import type { LabDocument, LabEdge, LabNode } from './model.ts'
import type { PanelFeedback } from './AudioTrimParts.tsx'
import styles from './GraphPanel.module.css'

function PortSelect(props: {
  label: string
  value: string
  testId: string
  options: PortOption[]
  onChange: (value: string) => void
}) {
  return (
    <label className={`${styles.field} ${styles.portField}`}>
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
    <div className={styles.connectBar}>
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
          disabled={!props.fromValue || !props.toValue}
          onClick={props.onConnect}
        >
          建立连线
        </button>
      </div>
      <p className={styles.status} data-testid="graph-connect-message" data-state={props.feedback.state}>
        {props.feedback.text}
      </p>
    </div>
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
      <h3 className={styles.listHeading}>节点</h3>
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

function EdgeCard({ edge, onDisconnect }: { edge: LabEdge; onDisconnect: (id: string) => void }) {
  const endpoints = `${edge.fromNodeId}:${edge.fromPortId} → ${edge.toNodeId}:${edge.toPortId}`
  return (
    <li className={styles.card} data-testid={`graph-edge-${edge.id}`}>
      <div className={styles.cardTop}>
        <span>
          <span className={styles.mono}>{edge.id}</span> {endpoints}
        </span>
        <button
          type="button"
          className={styles.dangerButton}
          aria-label={`断开 ${endpoints}`}
          onClick={() => onDisconnect(edge.id)}
        >
          断开
        </button>
      </div>
    </li>
  )
}

export function GraphEdgeMediaLists(props: { document: LabDocument; onDisconnect: (id: string) => void }) {
  return (
    <div>
      <h3 className={styles.listHeading}>连线</h3>
      <ul className={styles.cardList}>
        {props.document.edges.length === 0 ? (
          <li className={styles.muted}>暂无连线</li>
        ) : (
          props.document.edges.map((edge) => (
            <EdgeCard key={edge.id} edge={edge} onDisconnect={props.onDisconnect} />
          ))
        )}
      </ul>
      <h3 className={styles.listHeading}>媒体引用</h3>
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
