import { useArchiveSource } from './BoardArchiveMedia.tsx'
import { FontTools, Resize, textSize } from './BoardQuick.tsx'
import { useContext } from 'react'
import { DirectorEntry } from '../../ic-005/director-lab/CanvasDirectors.tsx'
import { BoardIcon } from './BoardIcon.tsx'
import { Preview, mediaSource } from './BoardMedia.tsx'
import { icons } from './BoardTools.tsx'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { removeNodes, curve, kinds, portPoint, type Kind } from './board-model.ts'
import type { Board } from './use-board.ts'
import styles from './Board.module.css'
import zoom from './BoardThumbnail.module.css'

function unlink(b: Board, id: string, port: string) {
  const edges = b.current.edges.filter((e) => e.toNodeId !== id || e.toPortId !== port)
  if (edges.length === b.current.edges.length) return
  b.commit({ ...b.current, edges, selection: [id] })
  b.report('已断开输入连线')
}
// 保持端口圆心与曲线端点重合，只移动命中框。窄节点中间留出可点选区域。
function portStyle(node: CanvasNode, point: { x: number; y: number }, input: boolean, k: number) {
  const target = Math.max(24, 24 / k)
  const inward = Math.min((target - 24) / 2, (node.width - target - 8 / k) / 2)
  const shift = input ? inward : -inward
  return {
    left: point.x - node.position.x + shift,
    top: point.y - node.position.y,
    width: target,
    height: target,
    '--port-shift': -shift + 'px',
    '--port-scale': Math.min(node.width / 32, Math.max(1, 0.74 / k)),
  }
}

function Ports({ node, b }: { node: CanvasNode; b: Board }) {
  return node.ports.map((port) => {
    const point = portPoint(node, port.id)
    const input = port.direction === 'input'
    const style = portStyle(node, point, input, b.view.k)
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
function needsThumbnail(node: CanvasNode, k: number) {
  if (node.type === 'group') return false
  const scale = node.type === 'text' ? 1 : Math.min(k, 1)
  return node.width * scale < 162 || node.height * scale < 100 || k < 0.55
}

function nodeLayout(node: CanvasNode, k: number) {
  const { position, width, height } = node
  return {
    left: position.x,
    top: position.y,
    width,
    height,
    '--text-size': node.type === 'text' ? textSize(node) + 'px' : undefined,
    '--edit-size': 24 / k + 'px',
    '--node-center': height / 2 + 'px',
    '--icon-size': Math.min(18 / k, width * 0.5, height * 0.8) + 'px',
  }
}

export function Nodes({ b, nodes, edit }: Props) {
  const activate = useDirectorActivation(b, edit)
  return nodes.map((node) => {
    const selected = b.current.selection.includes(node.id)
    const k = b.view.k
    const compact = needsThumbnail(node, k)
    return (
      <article
        key={node.id}
        className={compact ? styles.node + ' ' + zoom.compact : styles.node}
        style={nodeLayout(node, k)}
        title={compact ? node.title : undefined}
        data-short={compact && node.height * k < 80}
        data-mini={compact && node.width * k < 48}
        data-testid="board-node"
        data-node={node.id}
        data-kind={node.type}
        aria-keyshortcuts={node.type === 'director' ? 'Enter' : undefined}
        data-selected={selected}
        data-dim={!!b.highlight && node.type !== b.highlight}
        aria-label={node.title}
        tabIndex={0}
        onFocus={(e) => {
          if (b.surface.current) b.reveal(b.surface.current, e.currentTarget, e.target)
          if (e.target === e.currentTarget && !selected) b.select([node.id])
        }}
        onDoubleClick={(e) => {
          if (node.type !== 'director' || !(e.target instanceof Element && e.target.closest('button, a')))
            activate(node, e.currentTarget)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) {
            e.preventDefault()
            activate(node, e.currentTarget)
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
            <Preview node={node} showInfo={b.snapshot.showImageInfo} />
            <Ports node={node} b={b} />
          </>
        )}
        {selected && canResize(node, compact) && <Resize b={b} node={node} />}
        <Actions b={b} node={node} edit={edit} />
      </article>
    )
  })
}

function Actions({ node, b, edit }: Omit<Props, 'nodes'> & { node: CanvasNode }) {
  const archive = useArchiveSource(node)
  const url = mediaSource(node) ?? (['image', 'panorama'].includes(node.type) ? archive : undefined)
  return (
    <div className={styles.hover + ' ' + zoom.tools}>
      {node.type === 'text' && <FontTools b={b} node={node} />}
      <button
        aria-label="节点信息"
        title="节点信息"
        onClick={() => {
          b.select([node.id])
          b.showInfo(true)
        }}
      >
        ⓘ
      </button>
      <button aria-label="属性" title="属性" onClick={() => edit(node.id)}>
        <BoardIcon name="属性" />
      </button>
      <button aria-label="复制" title="复制" disabled={b.locked} onClick={() => b.duplicate(node)}>
        <BoardIcon name="复制" />
      </button>
      {url && (
        <a title="下载素材" aria-label="下载素材" download={node.title} href={url}>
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
            tabIndex={0}
            data-edge={edge.id}
            aria-label={a.title + ' 到 ' + c.title + ' 的连线'}
            onKeyDown={(e) => {
              if (!['Delete', 'Backspace'].includes(e.key)) return
              e.preventDefault()
              e.stopPropagation()
              if (!b.locked)
                b.commit({
                  ...b.current,
                  edges: b.current.edges.filter((item) => item !== edge),
                  selection: [],
                })
            }}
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

function useDirectorActivation(b: Board, edit: (id: string) => void) {
  const director = useContext(DirectorEntry)
  return (node: CanvasNode, origin: HTMLElement) => {
    if (node.type !== 'director') return edit(node.id)
    if (b.dirty) return b.report('请先保存画布修改，再进入导演台')
    if (b.locked || !director?.current) return b.report('当前无法编辑导演台，请核对画布写入权限')
    origin.focus({ preventScroll: true })
    director.current(origin, node.id, b.report)
  }
}

function canResize(node: CanvasNode, compact: boolean) {
  return !compact && ['image', 'panorama'].includes(node.type)
}
