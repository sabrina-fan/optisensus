import type { ReactNode } from 'react'
import styles from './editor.module.css'

export function EditorPanelHeader({
  title,
  note,
  children,
}: {
  title: string
  note: string | undefined
  children?: ReactNode
}) {
  return (
    <div className={styles.panelHead}>
      <div>
        <a href="#cut" className={styles.eyebrow}>
          ↑ 返回剪辑台
        </a>
        <h2>{title}</h2>
        {note && <p className={styles.note}>{note}</p>}
      </div>
      {children}
    </div>
  )
}
