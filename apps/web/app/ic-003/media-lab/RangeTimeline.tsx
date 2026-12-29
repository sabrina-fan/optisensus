'use client'

import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useRangeTimeline } from './range-timeline-hook.ts'
import styles from './RangeTimeline.module.css'

type RangeTimelineProps = {
  testId: string
  duration: number
  start: number
  end: number
  current: number
  minSpan?: number
  graphic?: ReactNode
  className?: string | undefined
  onRangeChange: (next: { start: number; end: number }) => void
  onSeek?: (time: number) => void
}

function percentOf(value: number, duration: number): number {
  if (duration <= 0) return 0
  return Math.max(0, Math.min(100, (value / duration) * 100))
}

type SelectionProps = {
  testId: string
  startPct: number
  widthPct: number
  span: number
  onMove: (event: ReactPointerEvent<HTMLElement>) => void
  onStart: (event: ReactPointerEvent<HTMLElement>) => void
  onEnd: (event: ReactPointerEvent<HTMLElement>) => void
}

function TimelineSelection(props: SelectionProps) {
  return (
    <div
      className={styles.timelineSelection}
      style={{ left: `${props.startPct}%`, width: `${props.widthPct}%` }}
      data-testid={`${props.testId}-selection`}
      onPointerDown={props.onMove}
    >
      <button
        type="button"
        className={`${styles.handle} ${styles.handleStart}`}
        data-testid={`${props.testId}-start`}
        aria-label="拖动选区起点"
        onPointerDown={props.onStart}
      >
        <span />
      </button>
      <span className={styles.rangeLabel}>{props.span.toFixed(2)} s</span>
      <button
        type="button"
        className={`${styles.handle} ${styles.handleEnd}`}
        data-testid={`${props.testId}-end`}
        aria-label="拖动选区终点"
        onPointerDown={props.onEnd}
      >
        <span />
      </button>
    </div>
  )
}

export function RangeTimeline(props: RangeTimelineProps) {
  const minSpan = props.minSpan ?? 0.5
  const { trackRef, beginDrag } = useRangeTimeline({
    duration: props.duration,
    start: props.start,
    end: props.end,
    minSpan,
    onRangeChange: props.onRangeChange,
    ...(props.onSeek === undefined ? {} : { onSeek: props.onSeek }),
  })
  const startPct = percentOf(props.start, props.duration)
  const endPct = percentOf(props.end, props.duration)
  return (
    <div
      ref={trackRef}
      className={props.className === undefined ? styles.timeline : `${styles.timeline} ${props.className}`}
      data-testid={props.testId}
      onPointerDown={(event) => beginDrag('playhead', event)}
    >
      {props.graphic}
      <TimelineSelection
        testId={props.testId}
        startPct={startPct}
        widthPct={Math.max(0, endPct - startPct)}
        span={props.end - props.start}
        onMove={(event) => beginDrag('move', event)}
        onStart={(event) => beginDrag('start', event)}
        onEnd={(event) => beginDrag('end', event)}
      />
      <div
        className={styles.playhead}
        style={{ left: `${percentOf(props.current, props.duration)}%` }}
        data-testid={`${props.testId}-playhead`}
      />
    </div>
  )
}
