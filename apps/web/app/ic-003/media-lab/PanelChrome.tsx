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
  return <p className={styles.hint}>{props.children}</p>
}

export function StatusLine(props: {
  testId: string
  state?: 'ok' | 'error' | 'idle'
  data?: Record<string, string | number>
  children: ReactNode
}) {
  const dataEntries = Object.entries(props.data ?? {}).map(([key, value]) => [`data-${key}`, value] as const)
  const dataProps = Object.fromEntries(dataEntries) as Record<string, string | number>
  return (
    <p className={styles.status} data-testid={props.testId} data-state={props.state ?? 'idle'} {...dataProps}>
      {props.children}
    </p>
  )
}
