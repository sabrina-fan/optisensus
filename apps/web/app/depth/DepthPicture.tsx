'use client'
import { useEffect, useRef, useState } from 'react'
import { seekPoint } from './depth-presentation.ts'
import type { Original } from './depth-source.ts'
import type { Marks, Point } from './depth-calibration.ts'
import styles from './DepthCalibration.module.css'

function durationMatches(duration: number, { clock, timing }: Original) {
  if (Math.abs(duration - clock.duration) < 0.002) return true
  const { origin, index } = timing
  if (!index || origin <= 0) return false
  // 有空白起始段时 Chromium 在解析完成后也会报告末帧的绝对 PTS。
  const last = origin + index.pts.at(-1)! / index.scale
  return Math.abs(duration - last) <= 0.000001 || Math.abs(duration - origin - clock.duration) <= 0.000001
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  point: ReturnType<typeof seekPoint>,
  rotation: number,
) {
  const { width, height } = ctx.canvas
  if (typeof VideoFrame === 'undefined') {
    if (rotation) throw Error('无法核实解码方向')
    ctx.drawImage(video, 0, 0, width, height)
    return 0
  }
  const decoded = new VideoFrame(video)
  try {
    const delta = decoded.timestamp - point.pts
    if (point.exact ? Math.abs(delta) > 1 : delta > 0) return delta
    if (!rotation) ctx.drawImage(decoded, 0, 0, width, height)
    else drawUnrotated(ctx, decoded, rotation)
    return 0
  } finally {
    decoded.close()
  }
}

function drawUnrotated(ctx: CanvasRenderingContext2D, frame: VideoFrame, rotation: number) {
  const { width, height } = ctx.canvas
  const angle = 'rotation' in frame ? frame.rotation : undefined
  if (
    typeof angle !== 'number' ||
    ![90, 180, 270].includes(angle) ||
    !('flip' in frame) ||
    frame.flip !== false ||
    angle % 180 !== rotation % 180
  )
    throw Error('无法核实解码方向')
  const [w, h] = angle === 180 ? [width, height] : [height, width]
  ctx.save()
  try {
    ctx.translate(width / 2, height / 2)
    ctx.rotate((-angle * Math.PI) / 180)
    ctx.drawImage(frame, -w / 2, -h / 2, w, h)
  } finally {
    ctx.restore()
  }
}

function useVideo(source: Original) {
  const [video, setVideo] = useState<HTMLVideoElement>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    const el = document.createElement('video')
    const url = URL.createObjectURL(source.blob)
    const { clock, timing } = source
    const { origin } = timing
    const timeout = setTimeout(() => fail(true), 15000)
    el.onloadeddata = () => {
      clearTimeout(timeout)
      if (
        Math.abs(el.currentTime - origin) > 0.000001 ||
        el.videoWidth !== clock.displayWidth ||
        el.videoHeight !== clock.displayHeight ||
        !durationMatches(el.duration, source)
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

// 分片 B 帧随机定位可能跳至下一关键帧。回到目标之前，逐个核对实际解码时间戳。
function seekVideo(
  video: HTMLVideoElement,
  point: ReturnType<typeof seekPoint>,
  paint: () => number,
  fail: () => void,
) {
  let live = true
  let handle: number | undefined
  let retry = 0
  const timeout = setTimeout(reject, 10000)
  function stop() {
    live = false
    clearTimeout(timeout)
    video.onseeked = null
    if (handle !== undefined) video.cancelVideoFrameCallback(handle)
    video.pause()
  }
  function reject() {
    if (!live) return
    stop()
    fail()
  }
  function receive() {
    if (!live || video.seeking) return
    try {
      const delta = paint()
      if (!delta) return stop()
      if (!point.exact || typeof video.requestVideoFrameCallback !== 'function') return reject()
      if (delta > 0) {
        if (retry >= 2) return reject()
        video.pause()
        video.currentTime = Math.max(0, point.pts / 1e6 - ++retry * 0.12)
        return
      }
      handle = video.requestVideoFrameCallback(receive)
      if (video.paused) {
        video.playbackRate = 0.25
        void video.play().catch(reject)
      }
    } catch {
      reject()
    }
  }
  video.onseeked = receive
  video.currentTime = point.time
  return stop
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
    const point = seekPoint(original.timing, frame)
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    return seekVideo(
      video,
      point,
      () => {
        const delta = drawFrame(ctx, video, point, original.clock.rotation)
        if (delta === 0) {
          show(frame)
          onReady(frame)
        }
        return delta
      },
      () => setError(true),
    )
  }, [video, failed, error, width, height, frame, onReady, original.timing, original.clock.rotation])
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
