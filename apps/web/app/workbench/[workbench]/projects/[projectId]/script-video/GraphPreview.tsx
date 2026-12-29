'use client'

import type { ScriptGraph } from '../../../../../../lib/script-video-types.ts'
import detailStyles from './script-video-detail.module.css'
import styles from './script-video.module.css'

function nodeMeta(node: ScriptGraph['nodes'][number]): string {
  const status = node.metadata.generationStatus
  if (typeof status === 'string' && status !== 'idle') return `${node.id} · ${node.role} · ${status}`
  return `${node.id} · ${node.role}`
}

function nodeExtra(node: ScriptGraph['nodes'][number]): string | null {
  if (node.role === 'video') {
    const assetVersionId = node.metadata.assetVersionId
    if (typeof assetVersionId === 'string' && assetVersionId.length > 0) {
      return `素材版本 ${assetVersionId}`
    }
    return null
  }
  return node.content
}

function NodeIcon({ role }: { role: string }) {
  const path =
    role === 'video'
      ? 'M3 5H15V19H3ZM15 10L21 6V18L15 14Z'
      : role === 'prompt'
        ? 'M4 20L16 8L12 4L0 16ZM18 2V6M16 4H20M18 14V20M15 17H21'
        : 'M4 4H20V20H4ZM8 9H16M8 14H13'
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  )
}

function NodeList({ graph, index, testId }: { graph: ScriptGraph; index: number; testId: string }) {
  const nodes = graph.nodes.filter((node) => node.rowIndex === index)
  return (
    <ul className={detailStyles.nodeList}>
      {nodes.map((node) => {
        const extra = nodeExtra(node)
        return (
          <li
            key={node.id}
            className={detailStyles.nodeCard}
            data-testid={`${testId}-node`}
            data-node-id={node.id}
            data-node-kind={node.kind}
            data-node-role={node.role}
          >
            <div className={detailStyles.nodeTitle}>
              <NodeIcon role={node.role} />
              {node.title}
            </div>
            <div className={detailStyles.nodeMeta}>{nodeMeta(node)}</div>
            {extra !== null ? <p className={detailStyles.nodeContent}>{extra}</p> : null}
          </li>
        )
      })}
    </ul>
  )
}

function Scenes({ graph, testId }: { graph: ScriptGraph; testId: string }) {
  return graph.rows.map((row, i) => (
    <details key={row.itemKey} className={detailStyles.scene} open={i === 0}>
      <summary>
        <strong>
          {row.itemKey}　{row.title}
        </strong>{' '}
        <span className={styles.small}>
          {row.ratio} · {row.seconds} 秒
        </span>
      </summary>
      <NodeList graph={graph} index={row.index} testId={testId} />
    </details>
  ))
}

function EdgeList({ graph, testId }: { graph: ScriptGraph; testId: string }) {
  return (
    <ul className={detailStyles.edgeList} data-testid={`${testId}-edges`}>
      {graph.edges.map((edge) => (
        <li
          key={edge.id}
          className={detailStyles.edgeItem}
          data-testid={`${testId}-edge`}
          data-edge-id={edge.id}
          data-from={edge.from}
          data-to={edge.to}
          data-reference-order={edge.referenceOrder}
        >
          <span>{edge.from}</span>
          <span>→</span>
          <span>{edge.to}</span>
          <span>引用序 {edge.referenceOrder}</span>
        </li>
      ))}
    </ul>
  )
}

function WarningList({ graph, testId }: { graph: ScriptGraph; testId: string }) {
  if (graph.warnings.length === 0) return null
  return (
    <ul className={detailStyles.warningList}>
      {graph.warnings.map((warning) => (
        <li
          key={`${warning.itemKey}:${warning.message}`}
          className={detailStyles.warningItem}
          data-testid={`${testId}-warning`}
          data-item-key={warning.itemKey}
        >
          文案 {warning.itemKey}：{warning.message}
        </li>
      ))}
    </ul>
  )
}

export function GraphPreview({
  graph,
  testId,
  title,
}: {
  graph: ScriptGraph
  testId: string
  title: string
}) {
  return (
    <div
      className={detailStyles.graph}
      data-testid={testId}
      data-node-count={graph.nodeCount}
      data-edge-count={graph.edgeCount}
      data-can-create={String(graph.canCreate)}
    >
      <div className={detailStyles.graphHead}>
        <h3>{title}</h3>
        <span className={styles.badge} data-testid={`${testId}-summary`}>
          {graph.nodeCount} 节点 · {graph.edgeCount} 连线
        </span>
      </div>
      <WarningList graph={graph} testId={testId} />
      <Scenes graph={graph} testId={testId} />
      <details className={detailStyles.scene}>
        <summary>查看连线与引用顺序</summary>
        <EdgeList graph={graph} testId={testId} />
      </details>
    </div>
  )
}
