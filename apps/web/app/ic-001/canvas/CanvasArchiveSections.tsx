import type { CanvasEdge, CanvasMediaSummary, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { CanvasGroupEntry } from './canvas-archive-model.ts'
import styles from './CanvasArchive.module.css'

export function GroupsSection({ groups }: { groups: CanvasGroupEntry[] }) {
  return (
    <section className={styles.subPanel} data-testid="canvas-groups-section">
      <h3>分组</h3>
      {groups.length === 0 ? (
        <p className={styles.muted}>暂无分组</p>
      ) : (
        <ul className={styles.detailList}>
          {groups.map(({ node, members }) => (
            <li
              key={node.id}
              className={styles.detailCard}
              data-testid="canvas-group"
              data-group-id={node.id}
            >
              <div>
                <strong>{node.id}</strong> <span className={styles.muted}>{node.title}</span>
              </div>
              <div>
                成员：
                <span className={styles.mono} data-testid="canvas-group-members">
                  {members.join(',')}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function EdgesSection({ edges }: { edges: CanvasEdge[] }) {
  return (
    <section className={styles.subPanel} data-testid="canvas-edges-section">
      <h3>连线关系</h3>
      {edges.length === 0 ? (
        <p className={styles.muted}>暂无连线</p>
      ) : (
        <ul className={styles.detailList}>
          {edges.map((edge) => (
            <li
              key={edge.id}
              className={styles.detailCard}
              data-testid="canvas-edge"
              data-edge-id={edge.id}
              data-from={edge.fromNodeId}
              data-to={edge.toNodeId}
              data-from-port={edge.fromPortId}
              data-to-port={edge.toPortId}
              data-reference-order={edge.referenceOrder === undefined ? '' : String(edge.referenceOrder)}
            >
              <strong>{edge.id}</strong>{' '}
              <span className={styles.mono}>
                {edge.fromNodeId}.{edge.fromPortId} → {edge.toNodeId}.{edge.toPortId}
              </span>
              {edge.referenceOrder === undefined ? null : <span> · 顺序 {edge.referenceOrder}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function MediaSection({ media }: { media: CanvasMediaSummary[] }) {
  return (
    <section className={styles.subPanel} data-testid="canvas-media-section">
      <h3>媒体摘要</h3>
      {media.length === 0 ? (
        <p className={styles.muted}>暂无媒体</p>
      ) : (
        <ul className={styles.detailList}>
          {media.map((item) => (
            <li
              key={item.storageKey}
              className={styles.detailCard}
              data-testid="canvas-media-item"
              data-storage-key={item.storageKey}
              data-sha256={item.sha256 ?? ''}
              data-mime-type={item.mimeType}
              data-bytes={String(item.bytes)}
            >
              <div className={styles.mono}>{item.path}</div>
              <div>
                {item.mimeType} · {item.bytes} B
              </div>
              <div className={styles.mono}>sha256: {item.sha256 ?? '缺失'}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function frameMarkerText(node: CanvasNode): string | undefined {
  if (node.metadata.derivedKind !== 'video-frame') return undefined
  const frameIndex = node.metadata.frameIndex
  const timeSeconds = node.metadata.timeSeconds
  const fps = node.metadata.fps
  return ` · 帧 ${String(frameIndex)} · ${String(timeSeconds)} 秒 · ${String(fps)} fps`
}

export function NodesSection({ nodes }: { nodes: CanvasNode[] }) {
  return (
    <section className={styles.subPanel} data-testid="canvas-nodes-section">
      <h3>节点（{nodes.length}）</h3>
      <ul className={styles.nodeList}>
        {nodes.map((node) => {
          const frameText = frameMarkerText(node)
          return (
            <li
              key={node.id}
              className={styles.nodeChip}
              data-testid="canvas-node"
              data-node-id={node.id}
              data-node-type={node.type}
              data-frame-index={
                node.metadata.derivedKind === 'video-frame' ? String(node.metadata.frameIndex) : ''
              }
              data-frame-time={
                node.metadata.derivedKind === 'video-frame' ? String(node.metadata.timeSeconds) : ''
              }
              data-mime-type={typeof node.metadata.mimeType === 'string' ? node.metadata.mimeType : ''}
            >
              <span className={styles.mono}>{node.id}</span> · {node.type} · {node.title}
              {frameText ? <span className={styles.frameTag}>{frameText}</span> : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
