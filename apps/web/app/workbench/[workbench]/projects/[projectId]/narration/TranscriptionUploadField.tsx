'use client'

import { formatByteSize } from '../../../../../../lib/jm-transcription-form.ts'
import type { JmBenchmark } from '../../../../../../lib/jm-transcription-types.ts'
import type { TranscriptionUploadState } from './use-transcription-upload.ts'
import styles from './transcription.module.css'

const ACCEPT = '.mp4,.mov,.webm,.mkv,video/mp4,video/quicktime,video/webm,video/x-matroska'

function UploadProgress({ upload }: { upload: TranscriptionUploadState }) {
  if (!upload.uploading) return null
  const progress = upload.progress
  const percent =
    progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : null
  const detail = progress ? `（${progress.completed}/${progress.total} 分片）` : ''
  return (
    <div
      className={styles.uploadProgress}
      data-testid="transcription-upload-progress"
      data-percent={percent === null ? 'indeterminate' : String(percent)}
    >
      <p className={styles.metaText}>
        正在上传 {upload.fileName ?? '对标视频'} {percent === null ? '处理中' : `${percent}%`}
        {detail}
      </p>
      {percent === null ? (
        <div
          className={styles.progressTrackIndeterminate}
          role="progressbar"
          aria-label="上传进度"
          data-testid="transcription-upload-progressbar"
          data-indeterminate="true"
        >
          <span className={styles.progressFillIndeterminate} />
        </div>
      ) : (
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-label="上传进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          data-testid="transcription-upload-progressbar"
          data-indeterminate="false"
        >
          <span className={styles.progressFill} style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  )
}

function BenchmarkSummary({ benchmark }: { benchmark: JmBenchmark }) {
  if (!benchmark) return null
  return (
    <div className={styles.benchmark} data-testid="transcription-benchmark" data-sha256={benchmark.sha256}>
      <p className={styles.selectedLine}>
        已登记对标视频：{benchmark.fileName} · {formatByteSize(benchmark.byteSize)} · {benchmark.contentType}
      </p>
      <p className={styles.mono} data-testid="transcription-benchmark-sha256">
        SHA-256 {benchmark.sha256}
      </p>
    </div>
  )
}

export function TranscriptionUploadField({
  upload,
  benchmark,
  disabled,
}: {
  upload: TranscriptionUploadState
  benchmark: JmBenchmark | null
  disabled: boolean
}) {
  const inputDisabled = disabled || upload.uploading
  return (
    <div className={styles.uploadBox}>
      <label className={styles.field}>
        <span>对标视频（支持 mp4 / mov / webm / mkv，最大 2GB）</span>
        <input
          className={styles.fileInput}
          type="file"
          accept={ACCEPT}
          data-testid="transcription-file-input"
          disabled={inputDisabled}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) upload.upload(file)
          }}
        />
      </label>
      {benchmark ? <BenchmarkSummary benchmark={benchmark} /> : null}
      <UploadProgress upload={upload} />
      {upload.error ? (
        <p className={styles.noticeError} data-testid="transcription-upload-error" role="alert">
          {upload.error}
        </p>
      ) : null}
    </div>
  )
}
