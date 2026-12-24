import type { CanvasLabStatus } from './use-canvas-workspace-core.ts'
import styles from './CanvasLab.module.css'

export function CanvasLabHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-002 · 无限画布实验室</p>
      <h1 className={styles.title}>画布视图与编辑</h1>
      <p className={styles.lede}>
        洁净室交互样例：拖拽对齐、缩放平移、小地图、框选、分组、撤销重做与剪贴板导入回退。所有内容均为合成样例，仅保存在本机浏览器。
      </p>
    </header>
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
