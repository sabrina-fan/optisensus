import type { CanvasLabStatus } from './use-canvas-workspace-core.ts'
import styles from './CanvasLab.module.css'

export function CanvasLabHeader() {
  return (
    <div className={styles.header}>
      <h1>画布视图与编辑</h1>
      <span>合成样例 · 仅保存在本机</span>
    </div>
  )
}

export function CanvasLabFooter({ status }: { status: CanvasLabStatus }) {
  return (
    <>
      <p className={styles.status} data-testid="canvas-status" data-state={status.state}>
        {status.message}
      </p>
      <p className={styles.footnote}>
        退出输入框后可使用快捷键；空格临时启用平移工具，Esc 取消选择并收起快捷键面板。
      </p>
    </>
  )
}
