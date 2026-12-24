'use client'

import {
  VideoActions,
  VideoFeedback,
  VideoInputs,
  VideoTimelineBlock,
  VideoTrimIntro,
} from './VideoTrimParts.tsx'
import { useVideoTrimPanelState, type VideoTrimPanelProps } from './use-video-trim.ts'
import styles from './MediaLab.module.css'

export function VideoTrimPanel(props: VideoTrimPanelProps) {
  const panel = useVideoTrimPanelState(props)
  return (
    <section
      className={styles.panel}
      data-testid="video-panel"
      data-ready={panel.ready ? 'true' : 'false'}
      data-duration={props.duration}
    >
      <VideoTrimIntro
        videoRef={panel.videoRef}
        ready={panel.ready}
        duration={props.duration}
        onDuration={props.onDuration}
        onReady={panel.markReady}
        onEnded={panel.markEnded}
      />
      {props.duration > 0 ? (
        <>
          <VideoTimelineBlock
            duration={props.duration}
            range={props.selection}
            current={panel.playback.current}
            onRangeChange={panel.actions.handleRangeChange}
            onSeek={panel.actions.handleSeek}
          />
          <VideoInputs
            range={props.selection}
            duration={props.duration}
            disabled={panel.verify.verify.state === 'running'}
            onStartChange={(raw) => panel.actions.handleInput('start', raw)}
            onEndChange={(raw) => panel.actions.handleInput('end', raw)}
          />
          <VideoActions
            playing={panel.playback.playing}
            ready={panel.ready}
            running={panel.verify.verify.state === 'running'}
            committed={panel.job.committed}
            onPlay={panel.actions.handlePlay}
            onVerify={panel.actions.handleVerify}
            onConfirm={panel.actions.handleConfirm}
            onCancel={panel.actions.handleCancel}
          />
        </>
      ) : (
        <p className={styles.muted}>等待合成视频元数据…</p>
      )}
      <VideoFeedback
        duration={props.duration}
        range={props.selection}
        verify={panel.verify.verify}
        status={panel.job.status}
      />
    </section>
  )
}
