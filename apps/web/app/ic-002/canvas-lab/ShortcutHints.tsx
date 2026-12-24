'use client'

import styles from './CanvasLab.module.css'

const SHORTCUTS = [
  'Cmd/Ctrl + Z：撤销；Cmd/Ctrl + Shift + Z 或 Cmd/Ctrl + Y：重做',
  'Cmd/Ctrl + A：全选节点；Esc：取消选择并收起本面板',
  'Cmd/Ctrl + G：将选中的多个未分组节点创建分组',
  'Delete / Backspace：删除选中节点（删除分组时保留子节点并解除引用）',
  'Cmd/Ctrl + C / V：复制并粘贴节点；系统粘贴文本、图片或视频到画布中心',
  'Space：临时反转选择/平移工具；中键拖动或平移工具可直接移动画布',
] as const

export function ShortcutHints() {
  return (
    <section className={styles.shortcutsPanel} data-testid="shortcuts-panel" aria-label="快捷键说明">
      <h2 className={styles.panelTitle}>快捷键</h2>
      <ul className={styles.shortcutList}>
        {SHORTCUTS.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  )
}
