import { useEffect, useEffectEvent, useRef } from 'react'
import type { Project } from './ui-ux-remake-import-model.ts'

function capture(video: HTMLVideoElement, canvas: HTMLCanvasElement | undefined) {
  if (!canvas || !canvas.hidden || video.readyState < 2 || video.seeking) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight)
  const w = video.videoWidth * scale
  const h = video.videoHeight * scale
  ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  canvas.hidden = false
}

function contains(ranges: TimeRanges, time: number) {
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= time && time < ranges.end(i)) return true
  }
  return false
}

// 复用当前预览，不创建第二个播放器。短片允许浏览器在已有可定位区间按需取帧。
function available(el: HTMLVideoElement, time: number) {
  return (
    contains(el.buffered, time) ||
    (el.duration <= 15 && contains(el.seekable, time) && contains(el.buffered, 0))
  )
}

function canSample(el: HTMLVideoElement) {
  return !el.seeking && el.readyState >= 2 && el.paused
}

function sampleTime(scene: Project['scenes'][number], fps: number) {
  return (scene.start + Math.floor((scene.end - scene.start) / 3)) / fps
}

export function useFrames(project: Project, fps: number | undefined) {
  const video = useRef<HTMLVideoElement>(null)
  const canvases = useRef(new Map<number, HTMLCanvasElement>())
  const pending = useRef<number | null>(null)
  const attempted = useRef(new Set<number>())
  const stopped = useRef(false)
  const cover = useRef<HTMLCanvasElement>(null)
  const { cancel, restore, takeOver } = controls(cover, pending, stopped, video)
  const sample = useEffectEvent(() => {
    const el = video.current
    if (!el || !fps || stopped.current || !canSample(el)) return
    const at = el.currentTime
    const current = project.scenes.findIndex((s) => s.end > at * fps + 0.0001)
    if (pending.current !== null) capture(el, canvases.current.get(current))
    const i = project.scenes
      .slice(0, 12)
      .findIndex(
        (s, i) =>
          !attempted.current.has(i) && canvases.current.get(i)?.hidden && available(el, sampleTime(s, fps)),
      )
    const next = project.scenes[i]
    if (next && cover.current) {
      attempted.current.add(i)
      if (pending.current === null) {
        pending.current = at
        capture(el, cover.current)
      }
      el.currentTime = sampleTime(next, fps)
      return
    }
    restore(el)
  })
  useEffect(() => {
    const el = video.current
    if (!fps || !el) return
    const events = ['suspend', 'progress', 'loadeddata', 'seeked']
    sample()
    for (const event of events) el.addEventListener(event, sample)
    return () => {
      for (const event of events) el.removeEventListener(event, sample)
    }
  }, [fps])
  function record(i: number) {
    if (stopped.current && video.current) capture(video.current, canvases.current.get(i))
  }
  return { video, canvases, pending, cover, cancel, takeOver, record }
}

function controls(
  cover: React.RefObject<HTMLCanvasElement | null>,
  pending: React.RefObject<number | null>,
  stopped: React.RefObject<boolean>,
  video: React.RefObject<HTMLVideoElement | null>,
) {
  function clear() {
    pending.current = null
    if (cover.current) cover.current.hidden = true
  }
  function cancel() {
    stopped.current = true
    clear()
  }
  function restore(el: HTMLVideoElement) {
    const time = pending.current
    if (time === null) return
    if (Math.abs(el.currentTime - time) > 0.001) el.currentTime = time
    else clear()
  }
  function takeOver() {
    const resume = pending.current
    cancel()
    if (resume !== null && video.current) video.current.currentTime = resume
  }
  return { cancel, restore, takeOver }
}
