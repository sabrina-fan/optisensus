'use client'

import { useEffect, useRef } from 'react'
import { formatByteSize, formatDurationMs } from '../../../../../../lib/video-generation-model.ts'
import type { VideoRegistration, VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import type { VideoPreview } from './video-workspace-types.ts'
import styles from './video.module.css'

function taskArtifactSummary(task: VideoTaskRecord, index: number): string | null {
  const artifact = task.generation?.artifacts.find((entry) => entry.index === index)
  if (!artifact) return null
  return `${artifact.width}×${artifact.height} · ${formatDurationMs(artifact.durationMs)} · ${artifact.mediaType}`
}

function ResultActions({
  task,
  registration,
  busyKey,
  onPlay,
  onDownload,
}: {
  task: VideoTaskRecord
  registration: VideoRegistration
  busyKey: string | null
  onPlay: (task: VideoTaskRecord, registration: VideoRegistration) => void
  onDownload: (registration: VideoRegistration) => void
}) {
  const busy = busyKey !== null
  return (
    <div className={styles.resultActions}>
      <button
        type="button"
        className={styles.ghostButton}
        data-testid="video-result-play"
        data-index={registration.index}
        disabled={busy}
        onClick={() => onPlay(task, registration)}
      >
        {busyKey === 'result:play' ? '获取播放授权中…' : '播放'}
      </button>
      <button
        type="button"
        className={styles.ghostButton}
        data-testid="video-result-download"
        data-index={registration.index}
        disabled={busy}
        onClick={() => onDownload(registration)}
      >
        {busyKey === 'result:download' ? '准备下载中…' : '下载'}
      </button>
    </div>
  )
}

export function RegisteredResult({
  task,
  registration,
  busyKey,
  onPlay,
  onDownload,
}: {
  task: VideoTaskRecord
  registration: VideoRegistration
  busyKey: string | null
  onPlay: (task: VideoTaskRecord, registration: VideoRegistration) => void
  onDownload: (registration: VideoRegistration) => void
}) {
  const version = registration.version
  const artifactSummary = taskArtifactSummary(task, registration.index)
  return (
    <li
      className={styles.resultItem}
      data-testid="video-result"
      data-index={registration.index}
      data-asset-id={registration.assetId}
      data-version-id={version.versionId}
    >
      <div className={styles.resultHead}>
        <strong>{registration.assetName}</strong>
        <span className={styles.badge}>v{version.versionNumber}</span>
      </div>
      {artifactSummary && <p className={styles.resultMeta}>{artifactSummary}</p>}
      <details className={styles.resultMeta}>
        <summary>资产与版本信息</summary>
        <p className={styles.resultFile}>
          <code>{version.fileName}</code> · {formatByteSize(version.byteSize)} · {version.contentType}
        </p>

        <p>
          资产 <code>{registration.assetId}</code> · 版本 <code>{version.versionId}</code>
        </p>
        <p className={styles.resultMeta}>
          SHA-256 <code title={version.sha256}>{version.sha256.slice(0, 16)}…</code>
        </p>
      </details>
      <ResultActions
        task={task}
        registration={registration}
        busyKey={busyKey}
        onPlay={onPlay}
        onDownload={onDownload}
      />
    </li>
  )
}

export function PreviewPanel({ preview, onClose }: { preview: VideoPreview; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    close.current?.focus()
  }, [preview])
  return (
    <section
      aria-label="视频播放"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !document.fullscreenElement) onClose()
      }}
      className={styles.previewPanel}
      data-testid="video-preview-panel"
    >
      <div className={styles.subHead}>
        <div>
          <h3>视频播放</h3>
          <details className={styles.metaText} data-testid="video-preview-name">
            <summary>文件与版本</summary>
            {preview.fileName} · 版本 <code>{preview.versionId}</code>
          </details>
        </div>
        <button
          type="button"
          className={styles.ghostButton}
          ref={close}
          data-testid="video-preview-close"
          onClick={onClose}
        >
          关闭播放
        </button>
      </div>
      <video
        key={`${preview.versionId}:${preview.url}`}
        className={styles.videoPlayer}
        aria-label={preview.fileName}
        data-testid="video-player"
        data-asset-id={preview.assetId}
        data-version-id={preview.versionId}
        controls
        playsInline
        preload="metadata"
        src={preview.url}
      />
    </section>
  )
}
