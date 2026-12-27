import { bounds } from './board-model.ts'
import type { Board } from './use-board.ts'
import styles from './Board.module.css'

export function BoardMap({ b }: { b: Board }) {
  const { x, y, k } = b.view
  const w = b.size().x / k,
    h = b.size().y / k
  const area = bounds(b.current.nodes)
  const left = Math.min(-x / k, area.left),
    top = Math.min(-y / k, area.top)
  const width = Math.max(w - x / k, area.right) - left,
    height = Math.max(h - y / k, area.bottom) - top
  return (
    <button
      aria-label="小地图定位"
      className={styles.map}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const cx = e.detail ? e.clientX - r.left : r.width / 2,
          cy = e.detail ? e.clientY - r.top : r.height / 2
        b.setView({
          x: (w / 2 - left - (cx * width) / r.width) * k,
          y: (h / 2 - top - (cy * height) / r.height) * k,
          k,
        })
      }}
    >
      <svg
        viewBox={[left, top, width, height].join(' ')}
        preserveAspectRatio="none"
        width="100%"
        height="100%"
      >
        {b.current.nodes.map((n) => (
          <rect
            key={n.id}
            {...n.position}
            width={n.width}
            height={n.height}
            rx="12"
            fill="currentColor"
            opacity=".5"
          />
        ))}
        <rect
          x={-x / k}
          y={-y / k}
          width={w}
          height={h}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </button>
  )
}
