'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'

import type { TrimRange } from './audio-trim-runtime.ts'
import {
  VideoActions,
  VideoFeedback,
  VideoHeader,
  VideoInputs,
  VideoPreview,
  VideoTimelineBlock,
} from './VideoTrimParts.tsx'
import { useVideoTrimPanelState, type VideoTrimPanelProps } from './use-video-trim.ts'
import styles from './VideoTrimPanel.module.css'

type VideoPanelState = ReturnType<typeof useVideoTrimPanelState>

function VideoWorkspace(props: {
  panel: VideoPanelState
  duration: number
  range: TrimRange
  onDuration: (duration: number) => void
}) {
  const { panel } = props
  const running = panel.verify.verify.state === 'running'
  return (
    <WorkspaceLayout
      variant="editor"
      label="视频选区裁剪"
      toolbar={<VideoHeader duration={props.duration} />}
      player={
        <VideoPreview
          videoRef={panel.videoRef}
          ready={panel.ready}
          duration={props.duration}
          onDuration={props.onDuration}
          onReady={panel.markReady}
          onEnded={panel.markEnded}
        />
      }
    >
      <div className={styles.videoRail}>
        <VideoTimelineBlock
          duration={props.duration}
          range={props.range}
          current={panel.playback.current}
          onRangeChange={panel.actions.handleRangeChange}
          onSeek={panel.actions.handleSeek}
        />
        <VideoInputs
          range={props.range}
          duration={props.duration}
          disabled={running}
          onStartChange={(raw) => panel.actions.handleInput('start', raw)}
          onEndChange={(raw) => panel.actions.handleInput('end', raw)}
        />
        <VideoActions
          playing={panel.playback.playing}
          ready={panel.ready}
          running={running}
          committed={panel.job.committed}
          onPlay={panel.actions.handlePlay}
          onVerify={panel.actions.handleVerify}
          onConfirm={panel.actions.handleConfirm}
          onCancel={panel.actions.handleCancel}
        />
      </div>
    </WorkspaceLayout>
  )
}

export function VideoTrimPanel(props: VideoTrimPanelProps) {
  const panel = useVideoTrimPanelState(props)
  return (
    <section
      className={styles.panel}
      data-testid="video-panel"
      data-ready={panel.ready ? 'true' : 'false'}
      data-duration={props.duration}
    >
      {props.duration > 0 ? (
        <>
          <VideoWorkspace
            panel={panel}
            duration={props.duration}
            range={props.selection}
            onDuration={props.onDuration}
          />
          <VideoFeedback
            duration={props.duration}
            range={props.selection}
            verify={panel.verify.verify}
            status={panel.job.status}
          />
        </>
      ) : (
        <>
          <VideoHeader duration={props.duration} />
          <p className={styles.muted}>等待合成视频元数据…</p>
        </>
      )}
    </section>
  )
}
