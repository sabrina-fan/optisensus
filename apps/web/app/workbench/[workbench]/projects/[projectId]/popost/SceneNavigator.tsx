import { useRef, useLayoutEffect } from 'react'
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
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = strip.current
    const item = row?.children[active]
    if (!row || !item) return
    const bounds = row.getBoundingClientRect()
    const selected = item.getBoundingClientRect()
    if (selected.left < bounds.left) row.scrollLeft += selected.left - bounds.left - 4
    else if (selected.right > bounds.right) row.scrollLeft += selected.right - bounds.right + 4
  }, [active])
  const last = scenes.length - 1
  const moves = new Map([
    ['ArrowLeft', Math.max(0, active - 1)],
    ['ArrowRight', Math.min(last, active + 1)],
    ['Home', 0],
    ['End', last],
  ])
  return (
    <div ref={strip} role="group" aria-label="选择分镜" className={styles.strip}>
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
