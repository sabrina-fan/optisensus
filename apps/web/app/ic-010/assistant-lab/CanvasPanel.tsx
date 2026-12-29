import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { CanvasProjectSummaryLite } from './assistant-api.ts'
import styles from './AssistantLab.module.css'

type Props = {
  canvases: readonly CanvasProjectSummaryLite[]
  focused: string
  selectedId: string
  canvas: CanvasProject | null
  canWrite: boolean
  loading: boolean
  creating: boolean
  error: string | null
  onSelect: (canvasId: string) => void
  onCreate: () => void
  onRefresh: () => void
}

function CanvasToolbar(props: Props) {
  const { canvases, selectedId, canWrite, loading, creating, onSelect, onCreate, onRefresh } = props
  return (
    <div className={styles.row}>
      <label className={styles.field} htmlFor="assistant-canvas">
        画布
        <select
          id="assistant-canvas"
          className={styles.select}
          data-testid="canvas-select"
          value={selectedId}
          onChange={(event) => onSelect(event.target.value)}
          disabled={loading || creating}
        >
          {canvases.length === 0 ? <option value="">暂无画布</option> : null}
          {canvases.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · v{item.version}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="canvas-create"
        disabled={!canWrite || creating || loading}
        onClick={onCreate}
      >
        {creating ? '创建中…' : '新建合成画布'}
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="canvas-refresh"
        disabled={loading || creating}
        onClick={onRefresh}
      >
        刷新画布
      </button>
      <span className={styles.badge} data-testid="canvas-permission" data-can-write={String(canWrite)}>
        {canWrite ? '可编辑' : '只读'}
      </span>
    </div>
  )
}

function CanvasNodes({ canvas, focused }: { canvas: CanvasProject; focused: string }) {
  const { nodes, edges, media } = canvas.document
  const groups = new Map(nodes.filter((n) => n.type === 'group').map((n) => [n.id, n.title]))
  if (nodes.length === 0) {
    return (
      <p className={styles.hint} data-testid="canvas-empty-nodes">
        当前画布没有节点。可新建合成画布或通过画布编辑页添加节点。
      </p>
    )
  }
  return (
    <>
      <div className={styles.columns} data-testid="canvas-nodes">
        {nodes.map((node) => {
          const content = typeof node.metadata.content === 'string' ? node.metadata.content : '—'
          const group =
            typeof node.metadata.groupId === 'string' ? groups.get(node.metadata.groupId) : undefined
          return (
            <article
              key={node.id}
              className={styles.card}
              data-testid={`canvas-node-${node.id}`}
              data-node-type={node.type}
              data-selected={String(focused === node.id)}
            >
              <div className={styles.row}>
                <strong>{node.title}</strong>
                {focused === node.id ? <span className={styles.badge}>当前选中</span> : null}
                <span className={styles.badge}>{node.type}</span>
                <span className={styles.mono}>{node.id}</span>
              </div>
              {group ? <div className={styles.muted}>所属分组 · {group}</div> : null}
              <div className={styles.muted}>正文：{content}</div>
              <div className={styles.muted}>
                位置 ({node.position.x}, {node.position.y}) · 尺寸 {node.width}×{node.height}
              </div>
            </article>
          )
        })}
      </div>
      <div className={styles.row}>
        <span className={styles.muted}>连线：</span>
        {edges.length === 0 ? (
          <span className={styles.muted}>无</span>
        ) : (
          edges.map((edge) => (
            <span key={edge.id} className={styles.mono} data-testid={`canvas-edge-${edge.id}`}>
              {edge.id}: {edge.fromNodeId}:{edge.fromPortId} → {edge.toNodeId}:{edge.toPortId}
            </span>
          ))
        )}
        <span className={styles.muted}>· 媒体 {media.length}</span>
      </div>
    </>
  )
}

export function CanvasPanel(props: Props) {
  const { canvas, loading, error, canWrite } = props
  return (
    <section className={styles.panel} data-testid="assistant-canvas-panel">
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>选择画布</h2>
        {canvas ? (
          <span
            className={styles.muted}
            data-testid="canvas-summary"
            data-version={String(canvas.version)}
            data-nodes={String(canvas.document.nodes.length)}
            data-edges={String(canvas.document.edges.length)}
          >
            版本 v{canvas.version} · 节点 {canvas.document.nodes.length} · 连线 {canvas.document.edges.length}
          </span>
        ) : null}
      </div>
      <p className={styles.hint}>这里列出所选工作空间的画布。新建示例含两个文本节点和一条连线。</p>
      <CanvasToolbar {...props} />
      {error ? (
        <p className={styles.errorBanner} role="alert" data-testid="canvas-error">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className={styles.hint} data-testid="canvas-loading">
          正在加载画布…
        </p>
      ) : null}
      {!loading && !canvas && !error ? (
        <p className={styles.hint} data-testid="canvas-empty">
          尚未选择画布。
          {canWrite ? '点击“新建合成画布”创建含两个文本节点和一条连线的合成画布。' : '当前账号为只读角色。'}
        </p>
      ) : null}
      {canvas ? (
        <>
          <div className={styles.row}>
            <strong data-testid="canvas-name">{canvas.name}</strong>
            <span className={styles.badge} data-testid="canvas-version">
              v{canvas.version}
            </span>
          </div>
          <details className={styles.nodes} key={canvas.id}>
            <summary>节点与连线</summary>
            <p className={styles.mono}>画布 ID · {canvas.id}</p>
            <CanvasNodes canvas={canvas} focused={props.focused} />
          </details>
        </>
      ) : null}
    </section>
  )
}
