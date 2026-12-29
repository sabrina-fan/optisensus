'use client'
import { useEffect, useState } from 'react'
import type { Curve } from './model.ts'
import { defaultTimeline } from './motion.ts'
import type { DirectorProject } from './model.ts'

export function useMotion(base: DirectorProject) {
  const [position, setPosition] = useState(0)
  const [playing, play] = useState(false)
  const [loop, setLoop] = useState(false)
  const [auto, setAuto] = useState(false)
  const [easing, setEasing] = useState<Curve>('linear')
  const [anchor, setAnchor] = useState(0)
  const { frames } = base.timeline ?? defaultTimeline
  const frame = Math.min(position, frames)
  const seek = (next: number) => {
    play(false)
    setPosition(Math.max(0, Math.min(frames, Math.round(next))))
  }
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    let id = 0
    const tick = (now: number) => {
      const cursor = anchor + Math.floor((Math.max(0, now - start) * 30) / 1000)
      if (cursor >= frames && !loop) {
        setPosition(frames)
        play(false)
        return
      }
      setPosition(cursor % frames)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [anchor, frames, loop, playing])
  return {
    base,
    auto,
    setAuto,
    frame,
    frames,
    seek,
    playing,
    loop,
    setLoop,
    easing,
    setEasing,
    pause: () => play(false),
    toggle: () => {
      setAnchor(frame === frames ? 0 : frame)
      play(!playing)
    },
  }
}
