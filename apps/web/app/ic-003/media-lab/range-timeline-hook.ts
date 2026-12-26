'use client'

import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { clamp, dragTrimRange } from './timing.ts'

export type DragMode = 'start' | 'end' | 'move' | 'playhead'

type RangeTimelineOptions = {
  duration: number
  start: number
  end: number
  minSpan: number
  onRangeChange: (next: { start: number; end: number }) => void
  onSeek?: (time: number) => void
}

export function useRangeTimeline(options: RangeTimelineOptions) {
  const trackRef = useRef<HTMLDivElement>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const latest = useRef(options)
  latest.current = options

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
    }
  }, [])

  const beginDrag = useCallback((mode: DragMode, event: ReactPointerEvent<HTMLElement>) => {
    const current = latest.current
    const rect = trackRef.current?.getBoundingClientRect()
    if (event.button !== 0 || current.duration <= 0 || !rect || rect.width <= 0) return
    event.preventDefault()
    event.stopPropagation()
    cleanupRef.current?.()
    const originX = event.clientX
    const timeAt = (clientX: number): number =>
      clamp(((clientX - rect.left) / rect.width) * current.duration, 0, current.duration)
    if (mode === 'playhead') {
      current.onSeek?.(clamp(timeAt(originX), current.start, current.end))
      return
    }
    const onMove = (moveEvent: PointerEvent): void => {
      if (mode === 'move' && Math.abs(moveEvent.clientX - originX) < 3) return
      const delta = ((moveEvent.clientX - originX) / rect.width) * current.duration
      const next = dragTrimRange(mode, {
        originStart: current.start,
        originEnd: current.end,
        delta,
        duration: current.duration,
        minSpan: current.minSpan,
      })
      current.onRangeChange({ start: next.start, end: next.end })
      current.onSeek?.(next.seek)
    }
    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      cleanupRef.current = null
    }
    const onUp = (): void => cleanup()
    cleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [])

  return { trackRef, beginDrag }
}
