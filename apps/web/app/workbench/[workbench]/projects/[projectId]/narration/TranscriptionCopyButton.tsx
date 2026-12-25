'use client'

import { useState } from 'react'
import styles from './transcription.module.css'

export function TranscriptionCopyButton({
  text,
  label,
  testId,
}: {
  text: string
  label: string
  testId: string
}) {
  const [message, setMessage] = useState<string | null>(null)
  const copy = (): void => {
    const clipboard: Clipboard | undefined = navigator.clipboard
    if (!clipboard) {
      setMessage('复制失败，请手动选择文本复制')
      return
    }
    void clipboard
      .writeText(text)
      .then(() => setMessage('已复制'))
      .catch(() => setMessage('复制失败，请手动选择文本复制'))
  }
  return (
    <span className={styles.copyWrap}>
      <button className={styles.smallButton} type="button" data-testid={testId} onClick={copy}>
        {label}
      </button>
      {message ? (
        <span className={styles.copyStatus} role="status" data-testid={`${testId}-status`}>
          {message}
        </span>
      ) : null}
    </span>
  )
}
