import type { CanvasProjectSummary } from '../../../lib/canvas-archive-types.ts'
import styles from './CanvasLayoutPreview.module.css'

export function CanvasLayoutPreview({ canvas }: { canvas: CanvasProjectSummary }) {
  if (!canvas.layout || canvas.status !== 'active' || canvas.deletedAt !== null) return null
  const { nodes, edges } = canvas.layout
  const centers = nodes.map(([x, y, w, h]) => ({ x: x + w / 2, y: y + h / 2 }))
  return (
    <svg aria-hidden="true" focusable="false" className={styles.preview} viewBox="-80 -80 1760 1160">
      {edges.map(([from, to], index) => {
        const a = centers[from]!
        const b = centers[to]!
        return <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      })}
      {nodes.map(([x, y, width, height], index) => (
        <rect
          key={index}
          x={x}
          y={y}
          width={width}
          height={height}
          rx={Math.min(40, width / 6, height / 6)}
        />
      ))}
    </svg>
  )
}
