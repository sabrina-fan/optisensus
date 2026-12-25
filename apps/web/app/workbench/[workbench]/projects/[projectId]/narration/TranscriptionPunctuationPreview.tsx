'use client'

import { TranscriptionChangeList } from './TranscriptionChangeList.tsx'
import type { PunctuationPreviewState } from './use-punctuation-preview.ts'
import styles from './transcription.module.css'

function PreviewResult({ preview }: { preview: PunctuationPreviewState }) {
  if (!preview.result) return null
  return (
    <div
      className={styles.previewResult}
      data-testid="transcription-punctuation-result"
      data-changed={preview.result.changed ? 'true' : 'false'}
    >
      <p className={styles.metaText} data-testid="transcription-preview-summary">
        {preview.result.changed
          ? `本次预览调整 ${preview.result.changes.length} 处标点，只更新文本框，尚未保存。`
          : '本次预览未改动文案。'}
      </p>
      <TranscriptionChangeList changes={preview.result.changes} testIdPrefix="transcription-preview-change" />
    </div>
  )
}

export function TranscriptionPunctuationPreview({
  preview,
  disabled,
}: {
  preview: PunctuationPreviewState
  disabled: boolean
}) {
  return (
    <div className={styles.punctuationBox} data-testid="transcription-punctuation-preview-box">
      <div className={styles.punctuationHead}>
        <div>
          <h4>标点恢复预览</h4>
          <p className={styles.metaText} data-testid="transcription-punctuation-hint">
            标点预览只更新下方文案文本框，不会自动保存；点击保存修改后才写入校订版。
          </p>
        </div>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="transcription-punctuation-preview"
          disabled={disabled || preview.busy}
          onClick={preview.run}
        >
          {preview.busy ? '正在补全标点…' : '补全标点（不改文字）'}
        </button>
      </div>
      {preview.message ? (
        <p className={styles.noticeOk} role="status" data-testid="transcription-punctuation-message">
          {preview.message}
        </p>
      ) : null}
      {preview.error ? (
        <p className={styles.noticeError} role="alert" data-testid="transcription-punctuation-error">
          {preview.error}
        </p>
      ) : null}
      <PreviewResult preview={preview} />
    </div>
  )
}
