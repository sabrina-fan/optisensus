import { useLayoutEffect, useRef } from 'react'
import type { Point } from './board-model.ts'
import type { Board } from './use-board.ts'
import { NodeChoices } from './BoardTools.tsx'
import styles from './Board.module.css'

export function ConnectionMenu({ b, anchor }: { b: Board; anchor: Point }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const close = () => b.offer(null)
  return (
    <dialog
      ref={ref}
      className={styles.menu}
      aria-label="引用该节点生成"
      style={{
        position: 'fixed',
        margin: 0,
        left: `clamp(8px, ${anchor.x}px, 100vw - 200px)`,
        top: `clamp(8px, ${anchor.y}px, 100dvh - 350px)`,
      }}
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
      }}
    >
      <strong>引用该节点生成</strong>
      <div className={styles.palette}>
        <NodeChoices locked={b.locked} choose={b.createLinked} />
      </div>
      <button onClick={close}>取消</button>
    </dialog>
  )
}
