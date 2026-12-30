import { useRef, useState } from 'react'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { Board } from './use-board.ts'
import s from './BoardQuick.module.css'

export function useReferences(board: Board, target: CanvasNode) {
  const { nodes, edges } = board.current
  const [items, sort] = useState(() => {
    const sources = new Map(
      nodes.filter((n) => ['image', 'panorama', 'video', 'audio'].includes(n.type)).map((n) => [n.id, n]),
    )
    return edges
      .filter((edge) => edge.toNodeId === target.id && sources.has(edge.fromNodeId))
      .sort((a, b) => (a.referenceOrder ?? Infinity) - (b.referenceOrder ?? Infinity))
      .map((edge) => sources.get(edge.fromNodeId)!)
  })
  const [changed, mark] = useState(false)
  const moving = useRef<number | null>(null)
  function move(from: number, to: number) {
    if (board.locked || from === to || !items[from] || !items[to]) return
    const next = items.slice()
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item!)
    sort(next)
    mark(true)
  }
  function apply(node: CanvasNode) {
    if (!changed) return board.patch(node)
    const order = new Map(items.map((n, i) => [n.id, i]))
    board.commit({
      nodes: nodes.map((n) => (n.id === node.id ? node : n)),
      selection: [node.id],
      edges: edges.map((e) => {
        const referenceOrder = order.get(e.fromNodeId)
        return e.toNodeId === node.id && referenceOrder !== undefined ? { ...e, referenceOrder } : e
      }),
    })
  }
  return { items, move, moving, apply, locked: board.locked }
}
export function BoardReferences({ items, move, moving, locked }: ReturnType<typeof useReferences>) {
  if (items.length < 2) return null
  return (
    <div className={s.references}>
      <strong>参考素材顺序</strong>
      <ol aria-label="参考素材顺序">
        {items.map((item, i) => (
          <li
            key={item.id}
            data-reference={item.id}
            draggable={!locked}
            onDragStart={(e) => {
              moving.current = i
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('application/x-canvas-reference', String(i))
            }}
            onDragEnd={() => {
              moving.current = null
            }}
            onDragOver={(e) => {
              if (moving.current !== null) e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (moving.current !== null) move(moving.current, i)
              moving.current = null
            }}
          >
            <span>
              {i + 1} · {item.title}
            </span>
            <button
              type="button"
              disabled={!i}
              aria-label={'前移第' + (i + 1) + '项'}
              onClick={() => move(i, i - 1)}
            >
              ↑
            </button>
            <button
              type="button"
              disabled={i === items.length - 1}
              aria-label={'后移第' + (i + 1) + '项'}
              onClick={() => move(i, i + 1)}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
