'use client'

import type { ReactNode } from 'react'
import styles from './MediaLab.module.css'

export function PanelHeader(props: { title: string; meta?: ReactNode }) {
  return (
    <div className={styles.panelHeader}>
      <h2 className={styles.panelTitle}>{props.title}</h2>
      {props.meta === undefined ? null : <span className={styles.muted}>{props.meta}</span>}
    </div>
  )
}

export function PanelHint(props: { children: ReactNode }) {
  return (
    <details className={styles.help}>
      <summary>操作与规则</summary>
      <p className={styles.hint}>{props.children}</p>
    </details>
  )
}
