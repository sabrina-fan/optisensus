'use client'

import { useEffect, type RefObject } from 'react'
import type { TrimRange } from './audio-trim-runtime.ts'
import { FIXTURES } from './document.ts'
import { PanelHeader, PanelHint } from './PanelChrome.tsx'
import { RangeTimeline } from './RangeTimeline.tsx'
import type { VerifyFeedback, VideoFeedback } from './use-video-trim.ts'
import { safeVideoFrameSummary } from './video-trim-runtime.ts'
import styles from './MediaLab.module.css'

export function VideoPreview(props: {
  videoRef: RefObject<HTMLVideoElement | null>
  ready: boolean
  duration: number
  onDuration: (duration: number) => void
  onReady: () => void
  onEnded: () => void
}) {
  useEffect(() => {
    const video = props.videoRef.current
    if (video === null) return
    if (Number.isFinite(video.duration) && video.duration > 0) props.onDuration(video.duration)
    if (video.readyState >= 2) props.onReady()
  }, [])
  return (
    <div className={styles.row}>
      <video
        ref={props.videoRef}
        className={styles.videoPreview}
        data-testid="video-preview"
        src={FIXTURES.video}
        preload="auto"
        muted
        playsInline
        onLoadedMetadata={(event) => {
          const duration = event.currentTarget.duration
          if (Number.isFinite(duration) && duration > 0) props.onDuration(duration)
        }}
        onLoadedData={props.onReady}
        onEnded={props.onEnded}
      />
      <span className={styles.badge} data-testid="video-ready" data-ready={props.ready ? 'true' : 'false'}>
        {props.ready ? '合成视频就绪' : '视频加载中'} ·{' '}
        {props.duration > 0 ? `${props.duration.toFixed(3)} s` : '--'}
      </span>
    </div>
  )
}

export function VideoTimelineBlock(props: {
  duration: number
  range: TrimRange
  current: number
  onRangeChange: (next: TrimRange) => void
  onSeek: (time: number) => void
}) {
  const span = props.range.end - props.range.start
  return (
    <>
      <RangeTimeline
        testId="video-trim-timeline"
        duration={props.duration}
        start={props.range.start}
        end={props.range.end}
        current={props.current}
        minSpan={0.5}
        onRangeChange={props.onRangeChange}
        onSeek={props.onSeek}
        graphic={<div className={styles.videoTrackGraphic} />}
      />
      <p
        className={styles.status}
        data-testid="video-trim-selection"
        data-start={props.range.start.toFixed(2)}
        data-end={props.range.end.toFixed(2)}
        data-span={span.toFixed(2)}
      >
        选区 {props.range.start.toFixed(2)}–{props.range.end.toFixed(2)} s（{span.toFixed(2)} s）· CFR30
        帧映射按向上取整对齐
      </p>
    </>
  )
}

export function VideoInputs(props: {
  range: TrimRange
  duration: number
  disabled: boolean
  onStartChange: (value: string) => void
  onEndChange: (value: string) => void
}) {
  return (
    <div className={styles.row}>
      <label className={styles.field}>
        <span>开始（秒）</span>
        <input
          className={styles.input}
          data-testid="video-start-input"
          type="number"
          min={0}
          max={Math.max(0, props.duration - 0.5)}
          step={0.01}
          disabled={props.disabled}
          value={props.range.start.toFixed(2)}
          onChange={(event) => props.onStartChange(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>结束（秒）</span>
        <input
          className={styles.input}
          data-testid="video-end-input"
          type="number"
          min={0.5}
          max={props.duration}
          step={0.01}
          disabled={props.disabled}
          value={props.range.end.toFixed(2)}
          onChange={(event) => props.onEndChange(event.target.value)}
        />
      </label>
      <span className={styles.muted}>合成 VP9 320×180 · 30 fps · Opus 48 kHz</span>
    </div>
  )
}

export function VideoActions(props: {
  playing: boolean
  ready: boolean
  running: boolean
  committed: boolean
  onPlay: () => void
  onVerify: () => void
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="video-play"
        disabled={!props.ready}
        onClick={props.onPlay}
      >
        {props.playing ? '暂停预览' : '从选区起点播放'}
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="video-verify-frames"
        disabled={!props.ready || props.running}
        onClick={props.onVerify}
      >
        {props.running ? '逐帧核对中…' : '逐帧核对合成帧标记'}
      </button>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="video-trim-confirm"
        disabled={!props.ready || props.committed || props.running}
        onClick={props.onConfirm}
      >
        确认裁剪为新节点（模拟）
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="video-trim-cancel"
        onClick={props.onCancel}
      >
        取消裁剪
      </button>
    </div>
  )
}

type OutputInfo = { first: string; last: string; count: string; text: string }

function videoOutputInfo(duration: number, range: TrimRange): OutputInfo {
  const checked = safeVideoFrameSummary(range, duration)
  if (checked.summary === null) {
    const reason = checked.error === null ? '未知错误' : checked.error
    return { first: '', last: '', count: '', text: `帧区间无效：${reason}` }
  }
  const frames = checked.summary.range
  return {
    first: String(frames.firstFrame),
    last: String(frames.lastFrame),
    count: String(frames.frameCount),
    text: checked.summary.text,
  }
}

function nullableNumber(value: number | null): string {
  return value === null ? '' : String(value)
}

export function VideoFeedback(props: {
  duration: number
  range: TrimRange
  verify: VerifyFeedback
  status: VideoFeedback
}) {
  const info = videoOutputInfo(props.duration, props.range)
  const verify = props.verify
  return (
    <>
      <p
        className={styles.mono}
        data-testid="video-trim-output-info"
        data-first={info.first}
        data-last={info.last}
        data-count={info.count}
        data-simulated="true"
      >
        {info.text}
      </p>
      <p
        className={styles.status}
        data-testid="video-verify-result"
        data-state={verify.state}
        data-first={nullableNumber(verify.first)}
        data-last={nullableNumber(verify.last)}
        data-count={nullableNumber(verify.count)}
      >
        {verify.text}
      </p>
      <p className={styles.status} data-testid="video-status" data-state={props.status.state}>
        {props.status.text}
      </p>
      <p className={styles.muted} data-testid="video-original-note">
        原始视频节点 video-1 与 media:video:cfr30 不会被修改；裁剪输出为 CFR30
        帧区间本机模拟元数据，不重新编码媒体文件。
      </p>
    </>
  )
}

export function VideoTrimIntro(props: {
  videoRef: RefObject<HTMLVideoElement | null>
  ready: boolean
  duration: number
  onDuration: (duration: number) => void
  onReady: () => void
  onEnded: () => void
}) {
  return (
    <>
      <PanelHeader
        title="5. 视频裁剪与 CFR30 帧区间（本机模拟）"
        meta={
          <span data-testid="video-panel-duration">
            {props.duration > 0 ? `${props.duration.toFixed(3)} s` : '等待元数据'}
          </span>
        }
      />
      <PanelHint>
        拖动选区把手或输入精确时间；播放从选区起点开始并在终点停止。逐帧核对会真实解码合成视频中 15–44
        帧的标记像素；确认裁剪仅在本机创建模拟元数据的派生节点，不重新编码视频、不访问外网。
      </PanelHint>
      <VideoPreview
        videoRef={props.videoRef}
        ready={props.ready}
        duration={props.duration}
        onDuration={props.onDuration}
        onReady={props.onReady}
        onEnded={props.onEnded}
      />
    </>
  )
}
