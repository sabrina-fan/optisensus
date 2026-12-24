'use client'

import {
  formatBytes,
  type PersonalAssetEntryView,
  type PersonalAssetFileView,
} from '../../../lib/personal-assets-model.ts'

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)} 秒`
}

function FileMetaRows({ file }: { file: PersonalAssetFileView }) {
  return (
    <>
      <div className="personal-meta-row">
        <span>资产版本</span>
        <code data-testid="personal-asset-version">{file.assetVersionId}</code>
      </div>
      <div className="personal-meta-row">
        <span>文件</span>
        <span data-testid="personal-asset-file">
          {file.fileName} · {file.contentType} · {formatBytes(file.byteSize)}
        </span>
      </div>
      <div className="personal-meta-row">
        <span>SHA-256</span>
        <code data-testid="personal-asset-sha">{file.sha256}</code>
      </div>
      {file.width !== null && file.height !== null ? (
        <div className="personal-meta-row">
          <span>尺寸</span>
          <span data-testid="personal-asset-dimensions">
            {file.width}×{file.height}
          </span>
        </div>
      ) : null}
      {file.durationMs !== null ? (
        <div className="personal-meta-row">
          <span>时长</span>
          <span data-testid="personal-asset-duration">{formatDuration(file.durationMs)}</span>
        </div>
      ) : null}
    </>
  )
}

function TagRows({ entry }: { entry: PersonalAssetEntryView }) {
  return (
    <>
      <div className="personal-meta-row">
        <span>标签</span>
        <span className="personal-tags">
          {entry.tags.length > 0 ? (
            entry.tags.map((tag) => (
              <span className="personal-tag" key={tag}>
                {tag}
              </span>
            ))
          ) : (
            <span>—</span>
          )}
        </span>
      </div>
      <div className="personal-meta-row">
        <span>分类 / 来源</span>
        <span>
          {entry.category ?? '未分类'}
          {entry.source ? ` · ${entry.source}` : ''}
        </span>
      </div>
    </>
  )
}

export function PersonalAssetMeta({ entry }: { entry: PersonalAssetEntryView }) {
  return (
    <div className="personal-meta">
      {entry.kind === 'text' && entry.content !== null ? (
        <p className="personal-content" data-testid="personal-asset-content">
          {entry.content}
        </p>
      ) : null}
      <div className="personal-meta-row">
        <span>条目 ID</span>
        <code data-testid="personal-asset-id">{entry.id}</code>
      </div>
      {entry.file ? <FileMetaRows file={entry.file} /> : null}
      <TagRows entry={entry} />
    </div>
  )
}
