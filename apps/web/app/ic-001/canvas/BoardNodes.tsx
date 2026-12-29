import { BoardIcon } from './BoardIcon.tsx'
import { Preview, mediaSource } from './BoardMedia.tsx'
import { icons } from './BoardTools.tsx'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { removeNodes, curve, kinds, portPoint, type Kind } from './board-model.ts'
import type { Board } from './use-board.ts'
import styles from './Board.module.css'

function unlink(b: Board, id: string, port: string) {
  const edges = b.current.edges.filter((e) => e.toNodeId !== id || e.toPortId !== port)
  if (edges.length === b.current.edges.length) return
  b.commit({ ...b.current, edges, selection: [id] })
  b.report('已断开输入连线')
}
function Ports({ node, b }: { node: CanvasNode; b: Board }) {
  return node.ports.map((port) => {
    const point = portPoint(node, port.id)
    const input = port.direction === 'input'
    // Grow the hit area inward on zoom-out so adjacent ports don't cover each other.
    const target = Math.max(24, 24 / b.view.k)
    const shift = ((input ? 1 : -1) * (target - 24)) / 2
    const style = {
      left: point.x - node.position.x + shift,
      top: point.y - node.position.y,
      width: target,
      height: target,
      '--port-shift': -shift + 'px',
      '--port-scale': Math.max(1, 0.74 / b.view.k),
    }
    const start = () =>
      b.setLink({ node: node.id, port: port.id, point: { x: point.x + 82, y: point.y + 28 } })
    return (
      <button
        key={port.id}
        type="button"
        disabled={b.locked}
        className={styles.port}
        style={style}
        aria-label={input ? '输入端口' : '输出端口'}
        title={input ? '连接输出端口，或点击断开输入' : '拖到输入端口连接'}
        data-owner={node.id}
        data-input={input ? port.id : undefined}
        data-output={input ? undefined : port.id}
        onPointerDown={(e) => {
          if (!input && e.button === 0) {
            start()
            e.currentTarget.setPointerCapture(e.pointerId)
          }
        }}
        onClick={(e) => {
          if (input && !b.link) {
            unlink(b, node.id, port.id)
            return
          }
          if (input) b.join(node.id, port.id)
          else if (e.detail === 0) start()
        }}
      />
    )
  })
}
type Props = { b: Board; nodes: CanvasNode[]; edit: (id: string) => void }
export function Nodes({ b, nodes, edit }: Props) {
  return nodes.map((node) => {
    const {
      position: { x, y },
      width,
      height,
    } = node
    const selected = b.current.selection.includes(node.id)
    return (
      <article
        key={node.id}
        className={styles.node}
        style={{ left: x, top: y, width, height }}
        data-testid="board-node"
        data-node={node.id}
        data-kind={node.type}
        data-selected={selected}
        data-dim={!!b.highlight && node.type !== b.highlight}
        aria-label={node.title}
        tabIndex={0}
        onFocus={(e) => {
          if (b.surface.current) b.reveal(b.surface.current, e.currentTarget, e.target)
          if (e.target === e.currentTarget && !selected) b.select([node.id])
        }}
        onDoubleClick={() => edit(node.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) {
            e.preventDefault()
            edit(node.id)
          }
        }}
      >
        <header>
          <i aria-hidden="true">{icons[node.type as Kind]}</i>
          <strong>{node.title}</strong>
          <small>{kinds[node.type as Kind]}</small>
          <button type="button" aria-label={'编辑' + node.title} onClick={() => edit(node.id)}>
            •••
          </button>
        </header>
        {node.type !== 'group' && (
          <>
            <Preview node={node} />
            <Ports node={node} b={b} />
          </>
        )}
        <Actions b={b} node={node} edit={edit} />
      </article>
    )
  })
}

function Actions({ node, b, edit }: Omit<Props, 'nodes'> & { node: CanvasNode }) {
  return (
    <div className={styles.hover}>
      <button aria-label="属性" title="属性" onClick={() => edit(node.id)}>
        <BoardIcon name="属性" />
      </button>
      <button aria-label="复制" title="复制" disabled={b.locked} onClick={() => b.duplicate(node)}>
        <BoardIcon name="复制" />
      </button>
      {mediaSource(node) && (
        <a title="下载素材" aria-label="下载素材" download={node.title} href={mediaSource(node)}>
          <BoardIcon name="下载" />
        </a>
      )}
      <button
        aria-label="删除节点"
        title="删除节点"
        disabled={b.locked}
        onClick={() => {
          b.commit(removeOne(b, node.id))
        }}
      >
        <BoardIcon name="删除" />
      </button>
    </div>
  )
}
function removeOne(b: Board, id: string) {
  return removeNodes({ ...b.current, selection: [id] })
}

export function Edges({ nodes, b }: Omit<Props, 'edit'>) {
  const table = new Map(nodes.map((n) => [n.id, n]))
  const from = b.link && table.get(b.link.node)
  return (
    <svg className={styles.edges} aria-label="连线">
      {b.current.edges.map((edge) => {
        const a = table.get(edge.fromNodeId),
          c = table.get(edge.toNodeId)
        if (!a || !c) return null
        const path = curve(portPoint(a, edge.fromPortId), portPoint(c, edge.toPortId))
        return (
          <path
            data-testid="board-edge"
            key={edge.id}
            data-kind={a.type}
            d={path}
            onDoubleClick={() =>
              b.commit({ ...b.current, edges: b.current.edges.filter((item) => item !== edge) })
            }
          />
        )
      })}
      {from && b.link && (
        <path
          data-testid="link-preview"
          style={{ pointerEvents: 'none' }}
          data-kind={from.type}
          d={curve(portPoint(from, b.link.port), b.link.point)}
          strokeDasharray="6 4"
        />
      )}
    </svg>
  )
}
