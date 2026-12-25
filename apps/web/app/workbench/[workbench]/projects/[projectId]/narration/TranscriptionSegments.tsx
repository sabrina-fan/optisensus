'use client'

import { formatMsClock, segmentListenWindow } from '../../../../../../lib/jm-transcription-form.ts'
import type { JmTranscriptionSegment } from '../../../../../../lib/jm-transcription-types.ts'
import styles from './transcription.module.css'

function SegmentSignals({ segment }: { segment: JmTranscriptionSegment }) {
  return (
    <>
      {segment.rawText.length > 0 && segment.rawText !== segment.text ? (
        <p className={styles.metaText} data-testid={`transcription-segment-raw-${segment.index}`}>
          原始识别：{segment.rawText}
        </p>
      ) : null}
      {segment.reasons.length > 0 ? (
        <p className={styles.metaText} data-testid={`transcription-segment-reasons-${segment.index}`}>
          复核原因：{segment.reasons.join('、')}
        </p>
      ) : null}
      {segment.uncertainWords.length > 0 ? (
        <p className={styles.metaText} data-testid={`transcription-segment-uncertain-${segment.index}`}>
          重点回听词语：{segment.uncertainWords.join('、')}
        </p>
      ) : null}
      {segment.timingGap ? (
        <p className={styles.dangerText} data-testid={`transcription-segment-gap-${segment.index}`}>
          时间缺口：{segment.timingReason ?? '时间位置缺失'}
        </p>
      ) : null}
    </>
  )
}

function SegmentItem({
  segment,
  listenDisabled,
  onListen,
}: {
  segment: JmTranscriptionSegment
  listenDisabled: boolean
  onListen: (beginMs: number | null, endMs: number | null) => void
}) {
  const noWindow = segmentListenWindow(segment.beginMs, segment.endMs) === null
  return (
    <li
      className={segment.needsReview ? styles.segmentReview : styles.segment}
      data-testid={`transcription-segment-${segment.index}`}
      data-needs-review={segment.needsReview ? 'true' : 'false'}
      data-begin-ms={segment.beginMs === null ? '' : String(segment.beginMs)}
      data-end-ms={segment.endMs === null ? '' : String(segment.endMs)}
    >
      <div className={styles.segmentHead}>
        <strong>第 {segment.index + 1} 句</strong>
        {segment.needsReview ? (
          <span className={styles.dangerBadge} data-testid={`transcription-segment-review-${segment.index}`}>
            建议重点检查
          </span>
        ) : null}
        <button
          className={styles.smallButton}
          type="button"
          data-testid={`transcription-listen-${segment.index}`}
          disabled={listenDisabled || noWindow}
          onClick={() => onListen(segment.beginMs, segment.endMs)}
        >
          回听 {formatMsClock(segment.beginMs)}—{formatMsClock(segment.endMs)}
        </button>
      </div>
      <p className={styles.segmentText} data-testid={`transcription-segment-text-${segment.index}`}>
        {segment.text}
      </p>
      <SegmentSignals segment={segment} />
    </li>
  )
}

export function TranscriptionSegments({
  segments,
  listenDisabled,
  onListen,
}: {
  segments: readonly JmTranscriptionSegment[]
  listenDisabled: boolean
  onListen: (beginMs: number | null, endMs: number | null) => void
}) {
  return (
    <section className={styles.subSection} data-testid="transcription-segments">
      <h4>分段与回听（{segments.length}句）</h4>
      {segments.length === 0 ? (
        <p className={styles.metaText} data-testid="transcription-segments-empty">
          暂无分段结果。
        </p>
      ) : (
        <ol className={styles.segmentList}>
          {segments.map((segment) => (
            <SegmentItem
              key={segment.index}
              segment={segment}
              listenDisabled={listenDisabled}
              onListen={onListen}
            />
          ))}
        </ol>
      )}
    </section>
  )
}
