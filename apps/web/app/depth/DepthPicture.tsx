'use client'
import { useEffect, useRef, useState } from 'react'
import type { Original } from './depth-source.ts'
import type { Marks, Point } from './depth-calibration.ts'
import styles from './DepthCalibration.module.css'

function useVideo(source: Original) {
  const [video, setVideo] = useState<HTMLVideoElement>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    const el = document.createElement('video')
    const url = URL.createObjectURL(source.blob)
    const { clock } = source
    const timeout = setTimeout(() => fail(true), 15000)
    el.onloadeddata = () => {
      clearTimeout(timeout)
      if (
        el.videoWidth !== clock.sourceWidth ||
        el.videoHeight !== clock.sourceHeight ||
        !(Math.abs(el.duration - clock.duration) < 0.002)
      )
        fail(true)
      else setVideo(el)
    }
    el.onerror = () => fail(true)
    el.muted = true
    el.preload = 'auto'
    el.src = url
    return () => {
      clearTimeout(timeout)
      el.onerror = null
      el.onloadeddata = null
      el.removeAttribute('src')
      el.load()
      URL.revokeObjectURL(url)
    }
  }, [source])
  return { video, failed }
}

type PictureProps = {
  original: Original
  frame: number
  marks: Marks | undefined
  disabled: boolean
  mark: (p: Point) => void
  onReady: (frame: number | null) => void
}
export function DepthPicture({ original, frame, marks, disabled, mark, onReady }: PictureProps) {
  const { video, failed } = useVideo(original)
  const ref = useRef<HTMLCanvasElement>(null)
  const [shown, show] = useState<number>()
  const [error, setError] = useState(false)
  const { width, height } = original.clock
  useEffect(() => {
    onReady(null)
    if (!video || failed || error) return
    const timeout = setTimeout(() => setError(true), 10000)
    function paint() {
      if (!video || video.seeking || Math.abs(video.currentTime - frame / 30) > 0.001) return
      const ctx = ref.current?.getContext('2d')
      if (!ctx || video.readyState < 2) return
      try {
        ctx.drawImage(video, 0, 0, width, height)
        show(frame)
        onReady(frame)
        clearTimeout(timeout)
      } catch {
        setError(true)
      }
    }
    video.onseeked = paint
    if (video.currentTime === frame / 30 && !video.seeking) paint()
    else video.currentTime = frame / 30
    return () => {
      clearTimeout(timeout)
      video.onseeked = null
    }
  }, [video, failed, error, width, height, frame, onReady])
  if (error || failed) return <p role="alert">无法核实原片尺寸、时长或解码画面，请换用受支持的原片。</p>
  const ready = shown === frame
  return (
    <div
      className={styles.picture}
      style={{ aspectRatio: width + '/' + height, maxWidth: Math.min(640, (560 * width) / height) }}
    >
      {!ready && <span role="status">正在定位原片…</span>}
      <canvas
        hidden={!ready}
        ref={ref}
        width={width}
        height={height}
        data-testid="depth-picture"
        data-frame={shown}
        aria-label="点选近景和远景"
        onClick={(e) => {
          if (disabled || !ready) return
          const box = e.currentTarget.getBoundingClientRect()
          const x = Math.floor(((e.clientX - box.left) * width) / box.width)
          const y = Math.floor(((e.clientY - box.top) * height) / box.height)
          if (x >= 0 && x < width && y >= 0 && y < height) mark([x, y])
        }}
      />
      {ready && marks?.near && <Marker point={marks.near} width={width} height={height} near />}
      {ready && marks?.far && <Marker point={marks.far} width={width} height={height} />}
    </div>
  )
}
function Marker({
  point,
  width,
  height,
  near,
}: {
  point: Point
  width: number
  height: number
  near?: boolean
}) {
  return (
    <span
      className={near ? styles.near : styles.far}
      style={{ left: ((point[0] + 0.5) * 100) / width + '%', top: ((point[1] + 0.5) * 100) / height + '%' }}
    >
      {near ? '近' : '远'}
    </span>
  )
}
