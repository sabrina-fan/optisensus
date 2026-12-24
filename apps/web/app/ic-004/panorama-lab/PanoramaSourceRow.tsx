'use client'

import { useState } from 'react'
import { PANORAMA_SOURCES, type PanoramaSource } from './fixtures.ts'
import type { Feedback } from './use-panorama-session.ts'
import styles from './PanoramaLab.module.css'

type PanoramaSourceRowProps = {
  source: PanoramaSource
  feedback: Feedback
  onReplace: (sourceKey: string) => void
}

export function PanoramaSourceRow(props: PanoramaSourceRowProps) {
  const [selectedKey, setSelectedKey] = useState(props.source.key)
  return (
    <div className={styles.controlBlock}>
      <div className={styles.blockTitle}>图源与替换</div>
      <div className={styles.sourceRow}>
        <select
          className={styles.select}
          data-testid="panorama-source-select"
          value={selectedKey}
          onChange={(event) => setSelectedKey(event.target.value)}
          aria-label="选择替换图源"
        >
          {PANORAMA_SOURCES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.title}（{item.key}）
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="panorama-replace-source"
          onClick={() => props.onReplace(selectedKey)}
        >
          替换图源
        </button>
      </div>
      <p className={styles.sourceMeta}>
        当前：{props.source.title} · {props.source.width}×{props.source.height} · 2:1 · sha256{' '}
        {props.source.digest.slice(0, 12)}…
      </p>
      <p className={styles.status} data-testid="panorama-source-message" data-state={props.feedback.state}>
        {props.feedback.text}
      </p>
    </div>
  )
}
