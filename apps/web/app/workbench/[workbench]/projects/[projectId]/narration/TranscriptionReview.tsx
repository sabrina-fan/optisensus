'use client'

import type { JmTranscriptionView } from '../../../../../../lib/jm-transcription-types.ts'
import { TranscriptionDetails } from './TranscriptionDetails.tsx'
import { TranscriptionSegments } from './TranscriptionSegments.tsx'
import { TranscriptionSourceTexts } from './TranscriptionSourceTexts.tsx'
import { useSegmentPlayer } from './use-segment-player.ts'
import styles from './transcription.module.css'

function PlayerBlock({
  previewUrl,
  previewError,
  canWrite,
  playerRef,
  message,
}: {
  previewUrl: string | null
  previewError: string | null
  canWrite: boolean
  playerRef: ReturnType<typeof useSegmentPlayer>['playerRef']
  message: string | null
}) {
  return (
    <div className={styles.playerBox}>
      {previewUrl ? (
        <video
          ref={playerRef}
          className={styles.video}
          data-testid="transcription-player"
          controls
          preload="metadata"
          src={previewUrl}
        />
      ) : (
        <p className={styles.metaText} data-testid="transcription-player-empty">
          {previewError ?? (canWrite ? '正在准备回听视频…' : '只读成员可查看转写文本；回听视频需要写权限。')}
        </p>
      )}
      {message ? (
        <p className={styles.noticeError} role="alert" data-testid="transcription-listen-message">
          {message}
        </p>
      ) : null}
    </div>
  )
}

export function TranscriptionReview({
  transcription,
  script,
  canWrite,
  previewUrl,
  previewError,
}: {
  transcription: JmTranscriptionView
  script: string
  canWrite: boolean
  previewUrl: string | null
  previewError: string | null
}) {
  const player = useSegmentPlayer()
  const listenDisabled = !canWrite || previewUrl === null
  return (
    <div className={styles.review} data-testid="transcription-review">
      <div className={styles.reviewHead}>
        <h3 data-testid="transcription-review-heading">
          回听校对 · {transcription.reviewCount}句建议重点检查
        </h3>
      </div>
      <PlayerBlock
        previewUrl={previewUrl}
        previewError={previewError}
        canWrite={canWrite}
        playerRef={player.playerRef}
        message={player.message}
      />
      <TranscriptionSegments
        segments={transcription.segments}
        listenDisabled={listenDisabled}
        onListen={player.listen}
      />
      <TranscriptionSourceTexts transcription={transcription} script={script} />
      <TranscriptionDetails transcription={transcription} />
    </div>
  )
}
