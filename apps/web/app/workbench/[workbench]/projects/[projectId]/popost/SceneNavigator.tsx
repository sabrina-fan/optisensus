import type { PopostSpec } from '../../../../../../lib/popost-types.ts'
import styles from './popost.module.css'

export function SceneNavigator({
  scenes,
  active,
  select,
}: {
  scenes: PopostSpec['scenes']
  active: number
  select: (index: number) => void
}) {
  const last = scenes.length - 1
  const moves = new Map([
    ['ArrowLeft', Math.max(0, active - 1)],
    ['ArrowRight', Math.min(last, active + 1)],
    ['Home', 0],
    ['End', last],
  ])
  return (
    <div role="group" aria-label="选择分镜" className={styles.strip}>
      {scenes.map((scene, index) => (
        <button
          type="button"
          key={index}
          aria-pressed={index === active}
          tabIndex={index === active ? 0 : -1}
          className={styles.scenePick}
          onClick={() => select(index)}
          onKeyDown={(e) => {
            const target = moves.get(e.key)
            if (target === undefined) return
            e.preventDefault()
            select(target)
            const next = e.currentTarget.parentElement?.children[target]
            if (next instanceof HTMLButtonElement) next.focus()
          }}
        >
          {String(index + 1).padStart(2, '0')} · {scene.heading || '未命名镜头'}
        </button>
      ))}
    </div>
  )
}
