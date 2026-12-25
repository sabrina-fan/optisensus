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

function NodeList({ graph, testId }: { graph: ScriptGraph; testId: string }) {
  return (
    <ul className={detailStyles.nodeList}>
      {graph.nodes.map((node) => {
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
            <div className={detailStyles.nodeTitle}>{node.title}</div>
            <div className={detailStyles.nodeMeta}>{nodeMeta(node)}</div>
            {extra !== null ? <p className={detailStyles.nodeContent}>{extra}</p> : null}
          </li>
        )
      })}
    </ul>
  )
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
          {edge.from} → {edge.to}（引用序 {edge.referenceOrder}）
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
      <NodeList graph={graph} testId={testId} />
      <EdgeList graph={graph} testId={testId} />
      <WarningList graph={graph} testId={testId} />
    </div>
  )
}
