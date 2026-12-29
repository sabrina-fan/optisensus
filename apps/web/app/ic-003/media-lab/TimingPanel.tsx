'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'

import type { TrimRange } from './audio-trim-runtime.ts'
import { PanelHeader, PanelHint } from './PanelChrome.tsx'
import { selectionTimeline, type SelectionTimeline } from './timing.ts'
import { useTimingMeasure, type OffsetMeasureState } from './use-timing-measure.ts'
import styles from './TimingPanel.module.css'

const SUBTITLES = [
  { start: 0.25, end: 0.9, text: '合成字幕一' },
  { start: 0.95, end: 1.8, text: '合成字幕二' },
] as const

type SafeTimeline = { ok: true; timeline: SelectionTimeline } | { ok: false; reason: string }

function safeTimeline(range: TrimRange, duration: number): SafeTimeline {
  try {
    return {
      ok: true,
      timeline: selectionTimeline({
        start: range.start,
        end: range.end,
        fps: 30,
        duration: Math.max(duration, range.end, 0.01),
        audioSampleRate: 48000,
        subtitles: SUBTITLES,
      }),
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

function TimingNumbers(props: { timeline: SelectionTimeline }) {
  const { frameRange, audioWindow } = props.timeline
  return (
    <>
      <p
        className={styles.status}
        data-testid="timing-frame-range"
        data-first={frameRange.firstFrame}
        data-last={frameRange.lastFrame}
        data-count={frameRange.frameCount}
        data-fps={frameRange.fps}
      >
        CFR30 帧区间：帧 {frameRange.firstFrame}–{frameRange.lastFrame}（{frameRange.frameCount} 帧，半开区间
        [{frameRange.firstFrame}, {frameRange.endFrameExclusive})）
      </p>
      <p
        className={styles.status}
        data-testid="timing-audio-window"
        data-start-sample={audioWindow.startSample}
        data-end-sample={audioWindow.endSample}
        data-sample-count={audioWindow.sampleCount}
        data-duration-ms={audioWindow.durationMs}
      >
        音频窗口：采样 {audioWindow.startSample}–{audioWindow.endSample}（{audioWindow.sampleCount} 采样 @
        48000 Hz，{audioWindow.durationMs} ms）
      </p>
    </>
  )
}

function TimingSubtitles(props: { timeline: SelectionTimeline }) {
  const { subtitles, start, end } = props.timeline
  return (
    <>
      <p className={styles.muted}>
        字幕时间轴（选区 {start.toFixed(2)}–{end.toFixed(2)} s 裁剪后本地时间）：
      </p>
      <ol className={styles.subtitleList}>
        {subtitles.length === 0 ? (
          <li className={styles.muted}>该选区没有字幕段</li>
        ) : (
          subtitles.map((cue, index) => (
            <li
              key={`${cue.text}-${index}`}
              data-testid={`timing-subtitle-${index}`}
              data-start={cue.start.toFixed(3)}
              data-end={cue.end.toFixed(3)}
            >
              {cue.start.toFixed(2)}–{cue.end.toFixed(2)} s · {cue.text}
            </li>
          ))
        )}
      </ol>
    </>
  )
}

function OffsetReader(props: { measure: OffsetMeasureState; onRun: () => void }) {
  return (
    <div className={styles.offsetBox}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="timing-measure"
        disabled={props.measure.state === 'loading'}
        onClick={props.onRun}
      >
        {props.measure.state === 'loading' ? '测量中…' : '测量音画偏移'}
      </button>
      <p
        className={styles.status}
        data-testid="timing-offset"
        data-state={props.measure.state}
        data-offset-ms={props.measure.offsetMs ?? ''}
      >
        {props.measure.text}
      </p>
    </div>
  )
}

export function TimingPanel(props: { duration: number; selection: TrimRange }) {
  const safe = safeTimeline(props.selection, props.duration)
  const { measure, run } = useTimingMeasure()
  return (
    <section
      className={styles.panel}
      data-testid="timing-panel"
      data-start={props.selection.start.toFixed(2)}
      data-end={props.selection.end.toFixed(2)}
    >
      <WorkspaceLayout
        variant="management"
        label="时间轴对照"
        actions={<OffsetReader measure={measure} onRun={() => void run()} />}
        toolbar={
          <>
            <PanelHeader title="时间轴与偏移" meta="选区与视频裁剪共享" />
            <PanelHint>
              半开帧区间按 ceil(start×30−ε) 与 ceil(end×30−ε) 计算；音频采样窗口为
              round(t×48000)；字幕按选区平移裁剪；偏移测量使用合成视频 0.25/0.75/1.25 s 的三处提示音。
            </PanelHint>
          </>
        }
      >
        <div className={styles.timingMetrics}>
          {safe.ok ? (
            <>
              <TimingNumbers timeline={safe.timeline} />
              <TimingSubtitles timeline={safe.timeline} />
            </>
          ) : (
            <p className={styles.status} data-testid="timing-invalid" data-state="error">
              时间轴无效：{safe.reason}
            </p>
          )}
        </div>
      </WorkspaceLayout>
    </section>
  )
}
