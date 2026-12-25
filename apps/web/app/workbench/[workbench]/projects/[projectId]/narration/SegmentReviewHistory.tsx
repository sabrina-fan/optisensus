'use client'

import type {
  JmSegmentReviewSegmentView,
  JmSegmentReviewView,
  JmSegmentVersionView,
} from '../../../../../../lib/jm-review-types.ts'
import { formatStamp, reviewSummary } from './segment-review-format.ts'
import styles from './segment-review.module.css'

type ReviewListProps = {
  segmentIndex: number
  versionNumber: number
  reviews: readonly JmSegmentReviewView[]
}

function VersionReviewList({ segmentIndex, versionNumber, reviews }: ReviewListProps) {
  if (reviews.length === 0) {
    return <p className={styles.metaText}>暂无复核记录。</p>
  }
  return (
    <ol className={styles.reviewList}>
      {reviews.map((review, reviewIndex) => (
        <li
          key={review.reviewId}
          data-testid={`segment-version-review-${segmentIndex}-${versionNumber}-${reviewIndex}`}
          data-review-status={review.status}
        >
          复核 {reviewIndex + 1}（{formatStamp(review.createdAt)}）：{reviewSummary(review)}
        </li>
      ))}
    </ol>
  )
}

type VersionActionsProps = {
  segmentIndex: number
  version: JmSegmentVersionView
  canWrite: boolean
  working: boolean
  onPreview: (versionId: string) => void
  onRestore: (versionId: string) => void
}

function VersionActions({
  segmentIndex,
  version,
  canWrite,
  working,
  onPreview,
  onRestore,
}: VersionActionsProps) {
  return (
    <div className={styles.versionActions}>
      <button
        className={styles.smallButton}
        type="button"
        data-testid={`segment-version-preview-${segmentIndex}-${version.versionNumber}`}
        disabled={working}
        onClick={() => onPreview(version.versionId)}
      >
        试听 v{version.versionNumber}
      </button>
      <button
        className={styles.smallButton}
        type="button"
        data-testid={`segment-version-restore-${segmentIndex}-${version.versionNumber}`}
        disabled={version.isActive || !canWrite || working}
        onClick={() => onRestore(version.versionId)}
      >
        {version.isActive ? '当前使用' : '恢复此版本'}
      </button>
    </div>
  )
}

function VersionMeta({ segmentIndex, version }: { segmentIndex: number; version: JmSegmentVersionView }) {
  const confirmationText = version.confirmation
    ? ` · 人工确认绑定此版本于 ${formatStamp(version.confirmation.confirmedAt)}`
    : ' · 尚无绑定此版本的人工确认'
  return (
    <>
      <p
        className={styles.metaText}
        data-testid={`segment-version-meta-${segmentIndex}-${version.versionNumber}`}
      >
        {version.byteSize} 字节 · SHA-256 {version.sha256}
      </p>
      <p className={styles.metaText}>
        导入于 {formatStamp(version.createdAt)}
        {confirmationText}
      </p>
    </>
  )
}

type VersionItemProps = {
  segmentIndex: number
  version: JmSegmentVersionView
  canWrite: boolean
  working: boolean
  previewVersionId: string | null
  onPreview: (versionId: string) => void
  onRestore: (versionId: string) => void
}

function VersionItem({
  segmentIndex,
  version,
  canWrite,
  working,
  previewVersionId,
  onPreview,
  onRestore,
}: VersionItemProps) {
  const testId = `segment-version-${segmentIndex}-${version.versionNumber}`
  return (
    <li
      className={version.isActive ? styles.versionActive : styles.versionCard}
      data-testid={testId}
      data-version-id={version.versionId}
      data-version-number={version.versionNumber}
      data-active={version.isActive ? 'true' : 'false'}
      data-confirmed={version.confirmation ? 'true' : 'false'}
      data-review-count={version.reviews.length}
    >
      <div className={styles.versionHead}>
        <strong>
          v{version.versionNumber} · {version.fileName}
        </strong>
        <span className={styles.badges}>
          {version.isActive ? <span className={styles.badge}>当前使用</span> : null}
          {version.confirmation ? (
            <span className={styles.badgeOk}>已试听确认</span>
          ) : (
            <span className={styles.badgeMuted}>未确认</span>
          )}
          {previewVersionId === version.versionId ? <span className={styles.badge}>试听中</span> : null}
        </span>
      </div>
      <VersionMeta segmentIndex={segmentIndex} version={version} />
      <VersionReviewList
        segmentIndex={segmentIndex}
        versionNumber={version.versionNumber}
        reviews={version.reviews}
      />
      <VersionActions
        segmentIndex={segmentIndex}
        version={version}
        canWrite={canWrite}
        working={working}
        onPreview={onPreview}
        onRestore={onRestore}
      />
    </li>
  )
}

type VersionHistoryProps = {
  segment: JmSegmentReviewSegmentView
  canWrite: boolean
  working: boolean
  previewVersionId: string | null
  onPreview: (versionId: string) => void
  onRestore: (versionId: string) => void
}

export function VersionHistory({
  segment,
  canWrite,
  working,
  previewVersionId,
  onPreview,
  onRestore,
}: VersionHistoryProps) {
  return (
    <section className={styles.versionSection} data-testid={`segment-versions-${segment.index}`}>
      <h4>版本与复核历史（{segment.versions.length}）</h4>
      {segment.versions.length === 0 ? (
        <p className={styles.metaText} data-testid={`segment-versions-empty-${segment.index}`}>
          尚无导入的视频版本，原视频会一直保留在版本历史中。
        </p>
      ) : (
        <ul className={styles.versionList}>
          {segment.versions.map((version) => (
            <VersionItem
              key={version.versionId}
              segmentIndex={segment.index}
              version={version}
              canWrite={canWrite}
              working={working}
              previewVersionId={previewVersionId}
              onPreview={onPreview}
              onRestore={onRestore}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
