'use client'
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import { previewCuesOf } from '../../../../../../lib/sound-model.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
import type { useEditorPreview } from './use-editor-preview.ts'
import styles from './timeline.module.css'

type Point = { id: string; label: string; frame: number; active: boolean }
type Head = { frame: number; seek: ((frame: number) => void) | undefined; points: Point[] }
const Playhead = createContext<Head>({ frame: -1, points: [], seek: undefined })
export const usePlayhead = () => useContext(Playhead)

function sameSource(detail: EditorRevisionDetail, plan: NonNullable<EditorSoundState['plan']>) {
  const { asset, fps, frameCount } = detail.snapshot.source
  const time = plan.timeline
  return (
    detail.revision === plan.editorRevision &&
    time.assetId === asset.assetId &&
    time.versionId === asset.versionId &&
    time.fps === fps &&
    time.frameCount === frameCount
  )
}
export function SoundPlayhead({
  children,
  preview,
  detail,
  sound,
}: {
  children: ReactNode
  preview: ReturnType<typeof useEditorPreview>
  detail: EditorRevisionDetail
  sound: EditorSoundState
}) {
  const { plan, draft, loading, loadError } = sound
  const points = useMemo(() => {
    if (!plan || loading || loadError || !sameSource(detail, plan)) return []
    const enabled = new Set(previewCuesOf(plan, draft).map((item) => item.actionId))
    return plan.actions.map(({ id, frame, label }) => ({ id, frame, label, active: enabled.has(id) }))
  }, [plan, draft, loading, loadError, detail])
  const ready = preview.metadataReady && points.length > 0
  const { currentFrame, seek } = preview
  const value = useMemo(
    () => ({ points, frame: ready ? currentFrame : -1, seek: ready ? seek : undefined }),
    [points, ready, currentFrame, seek],
  )
  return <Playhead.Provider value={value}>{children}</Playhead.Provider>
}

export function SoundLocate({ frame }: { frame: number }) {
  const head = usePlayhead()
  return (
    <button
      type="button"
      className="os-button os-button--ghost"
      disabled={!head.seek}
      aria-current={head.frame === frame ? 'true' : undefined}
      onClick={() => head.seek?.(frame)}
    >
      定位到帧 {frame}
    </button>
  )
}

function rowsOf(points: Point[], width: number, count: number) {
  const ends: number[] = []
  const marks = points.map((point) => {
    const left = Math.max(0, Math.min(width - 28, (width * point.frame) / count - 14))
    const free = ends.findIndex((end) => end <= left)
    const row = free === -1 ? ends.length : free
    ends[row] = left + 28
    return { ...point, style: { left, top: row * 28 } }
  })
  return { marks, style: { height: 28 * Math.max(1, ends.length) } }
}
export function EditorSoundTrack({ count }: { count: number }) {
  const { points, frame, seek } = usePlayhead()
  const lane = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = lane.current
    if (!el) return
    const resize = () => setWidth(el.clientWidth)
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    return () => observer.disconnect()
  }, [])
  const { marks, style } = useMemo(() => rowsOf(points, width, count), [points, width, count])
  return (
    <div ref={lane} className={styles.effects} style={style}>
      {!points.length && <span>当前修订暂无音效点</span>}
      {marks.map((item) => {
        const name = '定位音效 · ' + item.label + ' · 帧 ' + item.frame + (item.active ? '' : ' · 已关闭')
        return (
          <button
            key={item.id}
            type="button"
            title={name}
            aria-label={name}
            aria-current={frame === item.frame ? 'true' : undefined}
            data-muted={!item.active}
            disabled={!seek}
            style={item.style}
            onClick={() => seek?.(item.frame)}
          >
            {item.active ? '♪' : '○'}
          </button>
        )
      })}
    </div>
  )
}
