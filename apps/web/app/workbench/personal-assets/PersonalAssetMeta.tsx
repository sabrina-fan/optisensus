'use client'

import styles from './Library.module.css'
import {
  formatBytes,
  type PersonalAssetEntryView,
  type PersonalAssetFileView,
} from '../../../lib/personal-assets-model.ts'

import { CopyValue } from '../asset-browser/index.ts'

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)} 秒`
}

function FileMetaRows({ file }: { file: PersonalAssetFileView }) {
  return (
    <>
      <CopyValue label="资产版本" value={file.assetVersionId} testId="personal-asset-version" />
      <div className={styles.metaRow}>
        <span>文件</span>
        <span data-testid="personal-asset-file">
          {file.fileName} · {file.contentType} · {formatBytes(file.byteSize)}
        </span>
      </div>
      <CopyValue label="SHA-256" value={file.sha256} testId="personal-asset-sha" />
      {file.width !== null && file.height !== null ? (
        <div className={styles.metaRow}>
          <span>尺寸</span>
          <span data-testid="personal-asset-dimensions">
            {file.width}×{file.height}
          </span>
        </div>
      ) : null}
      {file.durationMs !== null ? (
        <div className={styles.metaRow}>
          <span>时长</span>
          <span data-testid="personal-asset-duration">{formatDuration(file.durationMs)}</span>
        </div>
      ) : null}
    </>
  )
}

export function PersonalAssetMeta({ entry }: { entry: PersonalAssetEntryView }) {
  return (
    <div className={styles.meta}>
      {entry.kind === 'text' && entry.content !== null ? (
        <p className={styles.content} data-testid="personal-asset-content">
          {entry.content}
        </p>
      ) : null}
      <details>
        <summary>{[entry.category, entry.tags.join(' / '), '详情'].filter(Boolean).join(' · ')}</summary>
        <CopyValue label="条目 ID" value={entry.id} testId="personal-asset-id" />
        {entry.file ? <FileMetaRows file={entry.file} /> : null}
        {entry.source ? (
          <div className={styles.metaRow}>
            <span>来源</span>
            <span>{entry.source}</span>
          </div>
        ) : null}
      </details>
    </div>
  )
}
