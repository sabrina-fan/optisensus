import { useRef } from 'react'
import type { Board } from './use-board.ts'
import styles from './Board.module.css'
import ui from './BoardActions.module.css'

export function ClearBoard({ b }: { b: Board }) {
  const modal = useRef<HTMLDialogElement>(null)
  const { nodes, edges } = b.current
  const disabled = b.locked || !(nodes.length || edges.length)
  function clear() {
    if (disabled || !modal.current?.open) return
    modal.current.close()
    b.offer(null)
    b.setLink(null)
    b.commit({ nodes: [], edges: [], selection: [] })
    b.report('已清空画布，保存前可撤销')
  }
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => modal.current?.showModal()}>
        清空画布
      </button>
      <dialog
        className={styles.dialog + ' ' + ui.confirm}
        ref={modal}
        aria-label="清空当前画布"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h2>清空当前画布？</h2>
        <p>
          将移除 {nodes.length} 个节点和 {edges.length} 条连线，保留画布和原始素材。保存前可撤销。
        </p>
        <footer>
          <button type="button" onClick={() => modal.current?.close()}>
            取消
          </button>
          <button type="button" className={ui.danger} disabled={disabled} onClick={clear}>
            确认清空
          </button>
        </footer>
      </dialog>
    </>
  )
}
