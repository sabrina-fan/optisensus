'use client'

import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { useRangeTimeline } from '../../ic-003/media-lab/range-timeline-hook.ts'
import { dragTrimRange } from '../../ic-003/media-lab/timing.ts'
import { useMediaPreview, usePeaks } from './media-range-preview.ts'
import styles from './MediaRange.module.css'

type Action = { operation: 'audio-extract' | 'video-trim' | 'audio-trim'; startMs?: number; endMs?: number }
type Props = {
  src: string
  kind: 'video' | 'audio'
  title: string
  busy: boolean
  error?: string | undefined
  onClose: () => void
  onApply: (value: Action) => void
}
type Preview = ReturnType<typeof useMediaPreview>
const minSpan = 0.5

function seconds(value: number) {
  return value.toFixed(3).replace(/(\.\d\d)0$/, '$1') + ' 秒'
}

function Waveform({ src }: { src: string }) {
  const peaks = usePeaks(src)
  if (!peaks) return <span role="status">正在解析波形…</span>
  if (!peaks.length) return <span role="status">波形不可用，仍可试听</span>
  return (
    <svg role="img" aria-label="音频波形" viewBox="0 0 480 100" preserveAspectRatio="none">
      <path
        stroke="currentColor"
        strokeWidth="2"
        d={peaks.map((peak, i) => `M${3 * i + 1} ${50 - peak * 46}v${peak * 92}`).join(' ')}
      />
    </svg>
  )
}

function adjustBoundary(event: KeyboardEvent, edge: 'start' | 'end', preview: Preview) {
  const {
    duration,
    range: { start, end },
    setRange,
    seek,
  } = preview
  const step = event.shiftKey ? 0.1 : 0.01
  const changes: Record<string, number> = {
    ArrowLeft: -step,
    ArrowDown: -step,
    ArrowRight: step,
    ArrowUp: step,
    Home: -duration,
    End: duration,
  }
  const delta = changes[event.key]
  if (typeof delta !== 'number') return
  event.preventDefault()
  const next = dragTrimRange(edge, { originStart: start, originEnd: end, duration, minSpan, delta })
  setRange({ start: next.start, end: next.end })
  seek(next.seek)
}

function Timeline({ preview, src, busy }: { preview: Preview; src?: string | undefined; busy: boolean }) {
  const {
    duration,
    range: { start, end },
    seek,
    setRange,
    current,
  } = preview
  const disabled = busy || duration <= minSpan
  const { trackRef, beginDrag } = useRangeTimeline({
    duration,
    start,
    end,
    minSpan,
    onSeek: seek,
    onRangeChange: (next) => {
      if (!disabled) setRange(next)
    },
  })
  const position = (value: number) => (duration ? `${(value / duration) * 100}%` : '0%')
  function handle(edge: 'start' | 'end') {
    const first = edge === 'start'
    const value = first ? start : end
    return (
      <button
        type="button"
        role="slider"
        disabled={disabled}
        className={styles.grip}
        aria-label={first ? '选区起点' : '选区终点'}
        aria-valuemin={first ? 0 : Math.min(duration, start + minSpan)}
        aria-valuemax={first ? Math.max(0, end - minSpan) : duration}
        aria-valuenow={value}
        aria-valuetext={seconds(value)}
        onPointerDown={(event) => beginDrag(edge, event)}
        onKeyDown={(event) => {
          adjustBoundary(event, edge, preview)
        }}
      />
    )
  }
  return (
    <div className={styles.track} ref={trackRef} onPointerDown={(event) => beginDrag('playhead', event)}>
      {src && <Waveform src={src} />}
      {duration > 0 && (
        <div
          className={styles.selection}
          style={{ left: position(start), width: position(end - start) }}
          onPointerDown={(event) => {
            if (!disabled) beginDrag('move', event)
          }}
        >
          {handle('start')}
          {handle('end')}
        </div>
      )}
      <span className={styles.cursor} style={{ left: position(current) }} />
    </div>
  )
}

function Transport({ preview, busy, kind }: { preview: Preview; busy: boolean; kind: Props['kind'] }) {
  const { duration, current, range, playing, seek, toggle } = preview
  const label = kind === 'video' ? '试看' : '试听'
  return (
    <>
      <div className={styles.row}>
        <button type="button" disabled={busy || !duration} onClick={toggle}>
          {playing ? '暂停' : label + '选区'}
        </button>
        <input
          aria-label="播放位置"
          type="range"
          min={range.start}
          max={range.end}
          step="0.01"
          disabled={busy || !duration}
          value={current}
          aria-valuetext={seconds(current)}
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
        />
        <span>{duration ? seconds(current) + ' / ' + seconds(duration) : '—'}</span>
      </div>
      <div className={styles.row}>
        <span>起点 {seconds(range.start)}</span>
        <span>终点 {seconds(range.end)}</span>
        <strong>已选 {seconds(range.end - range.start)}</strong>
      </div>
    </>
  )
}

function useApply({ busy, error, onApply }: Pick<Props, 'busy' | 'error' | 'onApply'>, preview: Preview) {
  const locked = useRef(false)
  useLayoutEffect(() => {
    locked.current = busy
  }, [busy, error])
  return (action: Action) => {
    if (locked.current || busy) return
    locked.current = true
    preview.pause()
    onApply(action)
  }
}

function Feedback({ duration, message }: { duration: number; message: string }) {
  return (
    <>
      <div className={styles.note}>
        {duration > 0 && duration < minSpan
          ? '原片不足 0.5 秒，无法截取。'
          : '拖动两端或用方向键微调，中间可整体移动。最短 0.5 秒。'}
      </div>
      {message && <div role="alert">{message}</div>}
    </>
  )
}

function Editor({ src, kind, busy, error, onApply }: Props) {
  const preview = useMediaPreview(src, busy)
  const { duration, range, attach, failure } = preview
  const video = kind === 'video'
  const apply = useApply({ busy, error, onApply }, preview)
  const trim = () =>
    apply({
      operation: video ? 'video-trim' : 'audio-trim',
      startMs: Math.round(range.start * 1000),
      endMs: Math.round(range.end * 1000),
    })
  return (
    <>
      {video ? (
        <video ref={attach} playsInline preload="auto" aria-label="视频预览" />
      ) : (
        <audio ref={attach} preload="auto" />
      )}
      <Timeline preview={preview} src={video ? undefined : src} busy={busy} />
      <Transport preview={preview} busy={busy} kind={kind} />
      <Feedback duration={duration} message={error || failure} />
      <div className={styles.actions}>
        {busy && <span role="status">处理中…</span>}
        {video && (
          <button
            type="button"
            disabled={busy || !duration}
            onClick={() => apply({ operation: 'audio-extract' })}
          >
            分离完整音轨
          </button>
        )}
        <button type="button" className={styles.primary} disabled={busy || duration < minSpan} onClick={trim}>
          截取{video ? '视频' : '音频'}
        </button>
      </div>
    </>
  )
}

export function MediaRangeDialog(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    const previous = document.activeElement
    node.showModal()
    return () => {
      node.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={styles.dialog}
      ref={dialog}
      aria-labelledby={heading}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        if (!props.busy) props.onClose()
      }}
    >
      <div className={styles.row}>
        <h2 id={heading}>{props.kind === 'audio' ? '音频' : '视频'}截取</h2>
        <span className={styles.title} title={props.title}>
          {props.title}
        </span>
        <button type="button" disabled={props.busy} aria-label="关闭" onClick={props.onClose}>
          ✕
        </button>
      </div>
      <Editor key={props.kind + props.src} {...props} />
    </dialog>
  )
}
