import { BoardIcon } from './BoardIcon.tsx'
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
      <button type="button" title="清空画布" disabled={disabled} onClick={() => modal.current?.showModal()}>
        <BoardIcon name="删除" />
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

export function Background({ b }: { b: Board }) {
  return (
    <select
      aria-label="画布背景"
      data-testid="board-background"
      disabled={b.locked}
      value={b.background}
      onChange={(e) =>
        b.setBackground(e.target.value === 'blank' ? 'blank' : e.target.value === 'dots' ? 'dots' : 'lines')
      }
    >
      <option value="dots">点阵</option>
      <option value="lines">网格</option>
      <option value="blank">纯色</option>
    </select>
  )
}
export function ImageInfoToggle({ b }: { b: Board }) {
  return (
    <button
      type="button"
      disabled={b.locked}
      title="图片信息"
      aria-pressed={b.snapshot.showImageInfo}
      onClick={() => b.commit({ ...b.current, showImageInfo: !b.snapshot.showImageInfo })}
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="m3 16 5-5 4 4 2-2 7 6M16 8v3" />
      </svg>
      图片信息
    </button>
  )
}
