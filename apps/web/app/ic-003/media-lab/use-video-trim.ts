'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { trackPlayback, type TrimRange } from './audio-trim-runtime.ts'
import type { DeriveInput, DeriveResult } from './document-ops.ts'
import { verifyRenderedFrames } from './frame-verification.ts'
import {
  VIDEO_FPS,
  fullVideoRange,
  normalizeTrimRange,
  parseNumberInput,
  videoFrameSummary,
} from './video-trim-runtime.ts'

export type VideoFeedback = { state: 'idle' | 'ok' | 'error'; text: string }

export type VerifyFeedback = {
  state: 'idle' | 'running' | 'ok' | 'error'
  text: string
  first: number | null
  last: number | null
  count: number | null
}

const IDLE_VERIFY: VerifyFeedback = {
  state: 'idle',
  text: '尚未逐帧核对',
  first: null,
  last: null,
  count: null,
}
const READY_STATUS: VideoFeedback = { state: 'idle', text: '' }

export function useVideoPlayback(videoRef: RefObject<HTMLVideoElement | null>) {
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const rafRef = useRef(0)
  const stopTicker = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
  }, [])
  const pause = useCallback(() => {
    videoRef.current?.pause()
    stopTicker()
    setPlaying(false)
  }, [videoRef, stopTicker])
  const start = useCallback(
    (startTime: number, endTime: number, onTime: (value: number) => void, onStop: () => void): boolean => {
      const video = videoRef.current
      if (!video) return false
      if (video.currentTime < startTime || video.currentTime >= endTime - 0.01) {
        video.currentTime = startTime
        onTime(startTime)
      }
      void video
        .play()
        .then(() => {
          setPlaying(true)
          stopTicker()
          rafRef.current = trackPlayback(video, endTime, onTime, () => {
            setPlaying(false)
            onStop()
          })
        })
        .catch(() => {
          setPlaying(false)
          onStop()
        })
      return true
    },
    [videoRef, stopTicker],
  )
  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])
  return { playing, setPlaying, current, setCurrent, pause, start }
}

export function useVideoVerify(videoRef: RefObject<HTMLVideoElement | null>) {
  const [verify, setVerify] = useState<VerifyFeedback>(IDLE_VERIFY)
  const reset = useCallback(() => setVerify(IDLE_VERIFY), [])
  const run = useCallback(
    async (range: TrimRange, duration: number) => {
      const video = videoRef.current
      if (!video) {
        setVerify({ state: 'error', text: '视频尚未就绪', first: null, last: null, count: null })
        return
      }
      setVerify({
        state: 'running',
        text: '正在逐帧核对合成帧标记…',
        first: null,
        last: null,
        count: null,
      })
      try {
        const result = await verifyRenderedFrames(video, range, duration, VIDEO_FPS)
        const { frameRange } = result
        setVerify({
          state: 'ok',
          text: `逐帧核对：${frameRange.firstFrame}–${frameRange.lastFrame}（${frameRange.frameCount} 帧），全部一致`,
          first: frameRange.firstFrame,
          last: frameRange.lastFrame,
          count: frameRange.frameCount,
        })
      } catch (error) {
        setVerify({
          state: 'error',
          text: `逐帧核对失败：${error instanceof Error ? error.message : String(error)}`,
          first: null,
          last: null,
          count: null,
        })
      }
    },
    [videoRef],
  )
  return { verify, run, reset }
}

type VideoTrimJobResult = { feedback: VideoFeedback; created: boolean }

function buildVideoTrimInput(range: TrimRange, summary: ReturnType<typeof videoFrameSummary>): DeriveInput {
  return {
    sourceNodeId: 'video-1',
    nodeId: 'video-trim-1',
    edgeId: 'edge-video-trim-1',
    title: `cfr30-sample 裁剪 ${range.start.toFixed(2)}-${range.end.toFixed(2)}（模拟）.webm`,
    type: 'video',
    media: {
      storageKey: 'video:trim-1',
      path: 'derived/cfr30-sample-trim-1.webm',
      mimeType: 'video/webm',
      bytes: 0,
    },
    metadata: {
      derivedKind: 'video-trim',
      simulated: true,
      trim: { start: range.start, end: range.end },
      durationMs: Math.round((range.end - range.start) * 1000),
      fps: VIDEO_FPS,
      frameRange: {
        firstFrame: summary.range.firstFrame,
        lastFrame: summary.range.lastFrame,
        endFrameExclusive: summary.range.endFrameExclusive,
        frameCount: summary.range.frameCount,
      },
      sourceBytes: 41193,
    },
  }
}

function applyVideoTrim(
  onDerive: (input: DeriveInput) => DeriveResult,
  range: TrimRange,
  duration: number,
): VideoTrimJobResult {
  try {
    const summary = videoFrameSummary(range, duration, VIDEO_FPS)
    const result = onDerive(buildVideoTrimInput(range, summary))
    if (!result.ok) {
      return { feedback: { state: 'error', text: `裁剪失败：${result.reason}` }, created: false }
    }
    return {
      feedback: {
        state: 'ok',
        text: `已创建派生视频节点 video-trim-1（本机模拟，不重新编码媒体）：${summary.text}；原始视频 video-1 与 media:video:cfr30 保留`,
      },
      created: true,
    }
  } catch (error) {
    return {
      feedback: {
        state: 'error',
        text: `裁剪失败：${error instanceof Error ? error.message : String(error)}`,
      },
      created: false,
    }
  }
}

export function useVideoTrimJob(onDerive: (input: DeriveInput) => DeriveResult) {
  const [status, setStatus] = useState<VideoFeedback>(READY_STATUS)
  const [committed, setCommitted] = useState(false)
  const clearStatus = useCallback(() => setStatus(READY_STATUS), [])
  const confirm = useCallback(
    (range: TrimRange, duration: number) => {
      const outcome = applyVideoTrim(onDerive, range, duration)
      if (outcome.created) setCommitted(true)
      setStatus(outcome.feedback)
    },
    [onDerive],
  )
  const cancel = useCallback((wasCommitted: boolean) => {
    setStatus({
      state: 'ok',
      text: wasCommitted
        ? '已重置选区：原始视频 video-1 与 media:video:cfr30 保留；已创建的模拟派生节点保持在图中'
        : '已取消裁剪：原始视频 video-1 与 media:video:cfr30 保持完整，未创建派生节点',
    })
  }, [])
  return { status, setStatus, committed, clearStatus, confirm, cancel }
}

type VideoTrimContext = {
  videoRef: RefObject<HTMLVideoElement | null>
  duration: number
  ready: boolean
  selection: TrimRange
  playback: ReturnType<typeof useVideoPlayback>
  verify: ReturnType<typeof useVideoVerify>
  job: ReturnType<typeof useVideoTrimJob>
  onSelectionChange: (next: TrimRange) => void
}

export type VideoTrimPanelProps = {
  duration: number
  selection: TrimRange
  onDuration: (duration: number) => void
  onSelectionChange: (next: TrimRange) => void
  onDerive: (input: DeriveInput) => DeriveResult
}

function seekVideoPreview(context: VideoTrimContext, time: number): void {
  const clamped = Math.max(0, Math.min(context.duration, time))
  const video = context.videoRef.current
  if (video && video.readyState >= 1) video.currentTime = clamped
  context.playback.setCurrent(clamped)
}

function changeVideoSelection(context: VideoTrimContext, next: TrimRange, seekTime?: number): void {
  context.playback.pause()
  const normalized = normalizeTrimRange(context.duration, next, 0.5)
  context.onSelectionChange(normalized)
  context.verify.reset()
  context.job.clearStatus()
  const target = seekTime === undefined ? Math.min(context.playback.current, normalized.end) : seekTime
  seekVideoPreview(context, target)
}

function toggleVideoPlayback(context: VideoTrimContext): void {
  const { playback, job, selection, videoRef } = context
  if (playback.playing) {
    playback.pause()
    job.setStatus({ state: 'ok', text: '已暂停预览，选区保持不变' })
    return
  }
  if (!videoRef.current || !context.ready) {
    job.setStatus({ state: 'error', text: '视频尚未就绪' })
    return
  }
  const { start, end } = selection
  const started = playback.start(start, end, playback.setCurrent, () => {
    job.setStatus({ state: 'ok', text: `已在选区终点 ${end.toFixed(2)} s 停止` })
  })
  job.setStatus(
    started
      ? { state: 'ok', text: `从选区起点 ${start.toFixed(2)} s 播放，将在 ${end.toFixed(2)} s 停止` }
      : { state: 'error', text: '视频播放尚未就绪' },
  )
}

function selectionForInput(selection: TrimRange, field: 'start' | 'end', value: number): TrimRange {
  return field === 'start' ? { start: value, end: selection.end } : { start: selection.start, end: value }
}

export function useVideoTrimActions(context: VideoTrimContext) {
  const { duration, selection, playback, verify, job, onSelectionChange } = context
  const handleRangeChange = (next: TrimRange): void => {
    changeVideoSelection(context, next)
  }
  const handleInput = (field: 'start' | 'end', raw: string): void => {
    const value = parseNumberInput(raw)
    if (value === null) return
    changeVideoSelection(context, selectionForInput(selection, field, value), Math.min(duration, value))
  }
  const handleSeek = (time: number): void => {
    seekVideoPreview(context, time)
  }
  const handlePlay = (): void => toggleVideoPlayback(context)
  const handleVerify = (): void => {
    playback.pause()
    job.clearStatus()
    void verify.run(selection, duration)
  }
  const handleConfirm = (): void => {
    playback.pause()
    job.confirm(selection, duration)
  }
  const handleCancel = (): void => {
    playback.pause()
    verify.reset()
    onSelectionChange(fullVideoRange(duration))
    seekVideoPreview(context, 0)
    job.cancel(job.committed)
  }
  return {
    handleRangeChange,
    handleInput,
    handleSeek,
    handlePlay,
    handleVerify,
    handleConfirm,
    handleCancel,
  }
}

export function useVideoTrimPanelState(props: VideoTrimPanelProps) {
  const [ready, setReady] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const playback = useVideoPlayback(videoRef)
  const verify = useVideoVerify(videoRef)
  const job = useVideoTrimJob(props.onDerive)
  const actions = useVideoTrimActions({
    videoRef,
    duration: props.duration,
    ready,
    selection: props.selection,
    playback,
    verify,
    job,
    onSelectionChange: props.onSelectionChange,
  })
  const markReady = (): void => setReady(true)
  const markEnded = (): void => playback.setPlaying(false)
  return { ready, videoRef, playback, verify, job, actions, markReady, markEnded }
}
