'use client'

import { isCaptureNode } from './document.ts'
import { readCaptureLineage } from './lineage.ts'
import type { LabEdge, LabMedia, LabNode } from './model.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

function DirectorNodeCard({ controller }: { controller: DirectorLabController }) {
  const project = controller.project
  const active = project.cameras.find((camera) => camera.id === project.activeCameraId)
  return (
    <article
      className={styles.directorCard}
      data-testid="graph-node-director-1"
      data-node-id="director-1"
      data-revision={project.revision}
      data-active-camera={project.activeCameraId}
    >
      <div className={styles.cardHead}>
        <span className={styles.nodeKind}>DIRECTOR</span>
        <span className={styles.nodeId}>director-1</span>
      </div>
      <h3>三维导演台</h3>
      <p>
        工程 v{project.revision} · {project.schema}
      </p>
      <p>
        当前机位：
        {active ? `${active.name}（FOV ${active.fov}° · ${active.aspectRatio}）` : '无效'}
      </p>
      <p>
        场景：{project.objects.length} 个对象 / {project.assets.length} 个素材 / {project.cameras.length}{' '}
        个机位
      </p>
      <p className={styles.mono}>资产引用 ref_synth_director · 状态 success</p>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="director-open"
        onClick={controller.openStage}
      >
        打开三维导演台
      </button>
    </article>
  )
}

export function CaptureNodeCard({ node }: { node: LabNode }) {
  const lineage = readCaptureLineage(node)
  if (!lineage) return null
  return (
    <article
      className={styles.shotCard}
      data-testid={`graph-node-${node.id}`}
      data-node-id={node.id}
      data-revision={lineage.directorRevision}
      data-camera-id={lineage.cameraId}
      data-camera-name={lineage.cameraName}
      data-sha256={lineage.sha256}
      data-width={lineage.width}
      data-height={lineage.height}
      data-bytes={lineage.bytes}
      data-source-node={lineage.sourceNodeId}
      data-media-key={lineage.mediaKey}
      data-asset-ref={lineage.assetReferenceId}
    >
      <img
        className={styles.shotImage}
        data-testid={`graph-image-${node.id}`}
        src={lineage.dataUrl}
        alt={`${lineage.title} 截图`}
      />
      <div className={styles.shotBody}>
        <div className={styles.cardHead}>
          <span className={styles.nodeKind}>IMAGE</span>
          <span className={styles.nodeId}>{node.id}</span>
        </div>
        <h3>{node.title}</h3>
        <a className={styles.secondaryButton} href={lineage.dataUrl} download={node.title}>
          下载 PNG
        </a>
        <p data-testid={`graph-lineage-${node.id}`}>{lineage.summary}</p>
        <p className={styles.mono}>
          {lineage.width}×{lineage.height} · {lineage.bytes} 字节 · {lineage.mediaKey}
        </p>
        <p className={styles.mono}>sha256 {lineage.sha256.slice(0, 24)}…</p>
        <p className={styles.mono}>
          血缘 {lineage.captureId} · {lineage.directorSchema} · 机位 {lineage.cameraId}
        </p>
      </div>
    </article>
  )
}

function GraphEdgeList({ edges }: { edges: LabEdge[] }) {
  return (
    <section>
      <h3 className={styles.subTitle}>画布连线</h3>
      {edges.length === 0 ? (
        <p className={styles.empty} data-testid="graph-edges-empty">
          尚无画布连线
        </p>
      ) : (
        <ul className={styles.edgeList}>
          {edges.map((edge) => (
            <li key={edge.id} data-testid={`graph-edge-${edge.id}`} className={styles.lineItem}>
              <span className={styles.mono}>
                {edge.fromNodeId}:{edge.fromPortId} → {edge.toNodeId}:{edge.toPortId}
              </span>
              <span className={styles.muted}>{edge.id}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function GraphMediaList({ media }: { media: LabMedia[] }) {
  return (
    <section>
      <h3 className={styles.subTitle}>媒体摘要</h3>
      <ul className={styles.mediaList}>
        {media.map((entry) => (
          <li
            key={entry.storageKey}
            data-testid={`graph-media-${entry.storageKey}`}
            data-mime={entry.mimeType}
            data-bytes={entry.bytes}
            data-sha256={entry.sha256 ?? ''}
            className={styles.mediaRow}
          >
            <span className={styles.mono}>{entry.storageKey}</span>
            <span className={styles.muted}>
              {entry.mimeType} · {entry.bytes} 字节
            </span>
            <span className={styles.mono}>
              {entry.path}
              {entry.sha256 === undefined ? '' : ` · sha256 ${entry.sha256.slice(0, 12)}…`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function CanvasPanel({ controller }: { controller: DirectorLabController }) {
  const shots = controller.document.nodes.filter(isCaptureNode)
  const document = controller.document
  return (
    <section className={styles.panel} data-testid="graph-panel">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>画布节点与截图来源</h2>
          <p className={styles.hint}>
            截图写回为图片节点并连线到导演台；图片节点保留导演台修订号、机位、素材版本与引用。
          </p>
        </div>
        <span
          className={styles.summary}
          data-testid="graph-summary"
          data-nodes={document.nodes.length}
          data-edges={document.edges.length}
          data-media={document.media.length}
          data-shots={shots.length}
        >
          节点 {document.nodes.length} · 连线 {document.edges.length} · 媒体 {document.media.length} · 截图{' '}
          {shots.length}
        </span>
      </div>
      <div className={styles.columns}>
        <div className={styles.nodeColumn}>
          <DirectorNodeCard controller={controller} />
          {shots.length === 0 ? (
            <p className={styles.empty} data-testid="graph-empty">
              尚未截图写回：打开导演台，调整机位后点击“截图当前机位并写回画布”。
            </p>
          ) : (
            <div className={styles.shotGrid}>
              {shots.map((node) => (
                <CaptureNodeCard key={node.id} node={node} />
              ))}
            </div>
          )}
        </div>
        <div className={styles.listColumn}>
          <GraphEdgeList edges={document.edges} />
          <GraphMediaList media={document.media} />
        </div>
      </div>
    </section>
  )
}
