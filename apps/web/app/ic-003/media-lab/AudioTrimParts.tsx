'use client'

import type { RefObject } from 'react'
import { audioTrimOutputText, type AudioTrimOutputState, type TrimRange } from './audio-trim-runtime.ts'
import { FIXTURES } from './document.ts'
import { RangeTimeline } from './RangeTimeline.tsx'
import { WaveformCanvas } from './WaveformCanvas.tsx'
import styles from './AudioTrimPanel.module.css'
import timelineStyles from './RangeTimeline.module.css'

export type PanelFeedback = { state: 'ok' | 'error' | 'idle'; text: string }

function AudioTrimTimeline(props: {
  duration: number
  range: TrimRange
  current: number
  peaks: readonly number[] | null | undefined
  onRangeChange: (next: TrimRange) => void
  onSeek: (time: number) => void
}) {
  const progressPct = props.duration > 0 ? (props.current / props.duration) * 100 : 0
  const rangePct: readonly [number, number] =
    props.duration > 0
      ? [(props.range.start / props.duration) * 100, (props.range.end / props.duration) * 100]
      : [0, 0]
  const span = props.range.end - props.range.start
  return (
    <>
      <RangeTimeline
        testId="audio-trim-timeline"
        duration={props.duration}
        start={props.range.start}
        end={props.range.end}
        current={props.current}
        minSpan={0.5}
        onRangeChange={props.onRangeChange}
        onSeek={props.onSeek}
        graphic={
          <WaveformCanvas
            peaks={props.peaks}
            progressPct={progressPct}
            rangePct={rangePct}
            className={timelineStyles.timelineWaveform}
          />
        }
      />
      <p
        className={styles.status}
        data-testid="audio-trim-selection"
        data-start={props.range.start.toFixed(2)}
        data-end={props.range.end.toFixed(2)}
        data-span={span.toFixed(2)}
      >
        选区 {props.range.start.toFixed(2)}–{props.range.end.toFixed(2)} s（{span.toFixed(2)} s）·
        拖动把手或输入精确时间
      </p>
    </>
  )
}

function AudioTrimInputs(props: {
  range: TrimRange
  duration: number
  disabled: boolean
  onStartChange: (value: string) => void
  onEndChange: (value: string) => void
}) {
  return (
    <div className={`${styles.row} ${styles.inputRow}`}>
      <label className={styles.field}>
        <span>开始（秒）</span>
        <input
          className={styles.input}
          data-testid="audio-start-input"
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
          data-testid="audio-end-input"
          type="number"
          min={0.5}
          max={props.duration}
          step={0.01}
          disabled={props.disabled}
          value={props.range.end.toFixed(2)}
          onChange={(event) => props.onEndChange(event.target.value)}
        />
      </label>
      <span className={styles.muted}>采样率 16000 Hz · 16-bit PCM 单声道</span>
    </div>
  )
}

function AudioTrimActions(props: {
  playing: boolean
  busy: boolean
  committed: boolean
  disabled: boolean
  onPlay: () => void
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className={`${styles.row} ${styles.actionRow}`}>
      <button
        type="button"
        className={styles.button}
        data-testid="audio-play"
        disabled={props.disabled}
        onClick={props.onPlay}
      >
        {props.playing ? '暂停预览' : '从选区起点播放'}
      </button>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="audio-trim-confirm"
        disabled={props.disabled || props.busy || props.committed}
        onClick={props.onConfirm}
      >
        {props.busy ? '裁剪中…' : '确认裁剪为新节点'}
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid="audio-trim-cancel"
        disabled={props.busy}
        onClick={props.onCancel}
      >
        取消裁剪
      </button>
    </div>
  )
}

function AudioTrimOutputInfo(props: { output: AudioTrimOutputState }) {
  const { output } = props
  return (
    <>
      <p
        className={styles.mono}
        data-testid="audio-trim-output-info"
        data-sample-rate={output.sampleRate}
        data-sample-count={output.sampleCount}
        data-bytes={output.bytes}
        data-duration-ms={Math.round(output.durationSeconds * 1000)}
      >
        {audioTrimOutputText(output)}
      </p>
      <audio
        controls
        data-testid="audio-trim-output"
        src={output.url}
        preload="metadata"
        style={{ width: '100%' }}
      />
    </>
  )
}

export function AudioTrimFeedback(props: { output: AudioTrimOutputState | null; status: PanelFeedback }) {
  return (
    <>
      <p className={styles.status} data-testid="audio-trim-status" data-state={props.status.state}>
        {props.status.text}
      </p>
      {props.output === null ? null : (
        <div className={styles.outputBox} data-testid="audio-trim-output-box">
          <strong>本机裁剪输出</strong>
          <AudioTrimOutputInfo output={props.output} />
        </div>
      )}
    </>
  )
}

export function AudioTrimMediaElement(props: {
  audioRef: RefObject<HTMLAudioElement | null>
  onTimeUpdate: (time: number) => void
  onEnded: () => void
}) {
  return (
    <audio
      ref={props.audioRef}
      data-testid="audio-trim-audio"
      src={FIXTURES.audio}
      preload="auto"
      onTimeUpdate={(event) => props.onTimeUpdate(event.currentTarget.currentTime)}
      onEnded={props.onEnded}
    />
  )
}

export function AudioTrimEditor(props: {
  duration: number
  range: TrimRange
  current: number
  peaks: readonly number[] | null | undefined
  playing: boolean
  busy: boolean
  committed: boolean
  onRangeChange: (next: TrimRange) => void
  onSeek: (time: number) => void
  onTimeInput: (field: 'start' | 'end', raw: string) => void
  onPlay: () => void
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <>
      <AudioTrimTimeline
        duration={props.duration}
        range={props.range}
        current={props.current}
        peaks={props.peaks}
        onRangeChange={props.onRangeChange}
        onSeek={props.onSeek}
      />
      <AudioTrimInputs
        range={props.range}
        duration={props.duration}
        disabled={props.busy}
        onStartChange={(raw) => props.onTimeInput('start', raw)}
        onEndChange={(raw) => props.onTimeInput('end', raw)}
      />
      <AudioTrimActions
        playing={props.playing}
        busy={props.busy}
        committed={props.committed}
        disabled={false}
        onPlay={props.onPlay}
        onConfirm={props.onConfirm}
        onCancel={props.onCancel}
      />
    </>
  )
}
