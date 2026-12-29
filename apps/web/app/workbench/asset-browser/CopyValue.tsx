'use client'

import { useState } from 'react'
import styles from './Browser.module.css'

export function CopyValue({ label, value, testId }: { label: string; value: string; testId?: string }) {
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setFeedback('已复制')
    } catch {
      setFeedback('请手动选取下方内容复制')
    }
  }
  return (
    <div className={styles.value}>
      <span>{label}</span>
      <button
        type="button"
        className="os-button os-button--ghost"
        aria-label={`复制${label}`}
        onClick={() => void copy()}
        onBlur={() => setFeedback('')}
      >
        复制
      </button>
      <span role="status">{feedback}</span>
      <code data-testid={testId}>{value}</code>
    </div>
  )
}
