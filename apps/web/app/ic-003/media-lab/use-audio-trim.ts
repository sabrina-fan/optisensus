'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  buildTrimmedWav,
  trackPlayback,
  type AudioTrimOutputState,
  type TrimRange,
} from './audio-trim-runtime.ts'
import type { DeriveInput, DeriveResult } from './document-ops.ts'
import { clamp, validateTrimInput, type TrimInputResult } from './timing.ts'

export type TrimFeedback = { state: 'ok' | 'error' | 'idle'; text: string }

const READY_STATUS: TrimFeedback = {
  state: 'idle',
  text: '拖动选区把手或输入起止时间，然后本机裁剪合成 WAV。',
}
const CANCELLED_STATUS: TrimFeedback = {
  state: 'ok',
  text: '已取消裁剪：原始音频 audio-1 与 media:audio:pace 保持完整，未创建派生节点',
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function useTrimSelection(duration: number) {
  const [range, setRangeState] = useState<TrimRange | null>(null)
  const [current, setCurrent] = useState(0)
  const selection = range ?? { start: 0, end: duration > 0 ? duration : 0 }
  const apply = useCallback(
    (next: TrimRange) => {
      if (duration <= 0) return
      const start = round2(clamp(next.start, 0, Math.max(0, duration - 0.5)))
      const end = round2(clamp(next.end, Math.min(duration, start + 0.5), duration))
      setRangeState({ start, end })
      setCurrent((value) => clamp(value, start, end))
    },
    [duration],
  )
  const handleTimeInput = useCallback(
    (field: 'start' | 'end', raw: string): TrimInputResult => {
      if (duration <= 0) return { ok: false, reason: '媒体时长尚未就绪' }
      const base = range ?? { start: 0, end: duration }
      const result = validateTrimInput(base, field, raw, duration)
      if (!result.ok) return result
      apply(result.range)
      return result
    },
    [range, duration, apply],
  )
  const reset = useCallback(() => {
    if (duration > 0) setRangeState({ start: 0, end: duration })
    setCurrent(0)
  }, [duration])
  useEffect(() => {
    if (duration > 0 && range === null) setRangeState({ start: 0, end: duration })
  }, [duration, range])
  return { selection, apply, handleTimeInput, reset, current, setCurrent }
}

export function useTrimPlayback(audioRef: RefObject<HTMLAudioElement | null>) {
  const [playing, setPlaying] = useState(false)
  const rafRef = useRef(0)
  const stopTicker = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
  }, [])
  const pause = useCallback(() => {
    audioRef.current?.pause()
    stopTicker()
    setPlaying(false)
  }, [audioRef, stopTicker])
  const start = useCallback(
    (startTime: number, endTime: number, onTime: (value: number) => void, onStop: () => void): boolean => {
      const audio = audioRef.current
      if (!audio) return false
      if (audio.currentTime < startTime || audio.currentTime >= endTime - 0.01) {
        audio.currentTime = startTime
        onTime(startTime)
      }
      void audio
        .play()
        .then(() => {
          setPlaying(true)
          stopTicker()
          rafRef.current = trackPlayback(audio, endTime, onTime, () => {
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
    [audioRef, stopTicker],
  )
  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])
  return { playing, setPlaying, pause, start }
}

type TrimJobResult = { ok: true; output: AudioTrimOutputState } | { ok: false; reason: string }

async function performAudioTrim(
  range: TrimRange,
  onDerive: (input: DeriveInput) => DeriveResult,
): Promise<TrimJobResult> {
  try {
    const trimmed = await buildTrimmedWav(range)
    const result = onDerive({
      sourceNodeId: 'audio-1',
      nodeId: 'audio-trim-1',
      edgeId: 'edge-audio-trim-1',
      title: `pace-sample 裁剪 ${range.start.toFixed(2)}-${range.end.toFixed(2)}.wav`,
      type: 'audio',
      media: {
        storageKey: 'audio:trim-1',
        path: 'derived/pace-sample-trim-1.wav',
        mimeType: 'audio/wav',
        bytes: trimmed.slice.wav.byteLength,
        sha256: trimmed.sha256,
      },
      metadata: {
        derivedKind: 'audio-trim',
        trim: { start: range.start, end: range.end },
        durationMs: Math.round(trimmed.slice.durationSeconds * 1000),
        sampleRate: trimmed.slice.sampleRate,
        channels: trimmed.slice.channels,
        sampleCount: trimmed.slice.sampleCount,
        sourceBytes: trimmed.sourceBytes,
      },
    })
    if (!result.ok) return { ok: false, reason: result.reason }
    const url = URL.createObjectURL(new Blob([trimmed.slice.wav], { type: 'audio/wav' }))
    return {
      ok: true,
      output: {
        url,
        sampleRate: trimmed.slice.sampleRate,
        channels: trimmed.slice.channels,
        sampleCount: trimmed.slice.sampleCount,
        bytes: trimmed.slice.wav.byteLength,
        durationSeconds: trimmed.slice.durationSeconds,
        sha256: trimmed.sha256,
      },
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

export function useAudioTrimJob(onDerive: (input: DeriveInput) => DeriveResult) {
  const [status, setStatus] = useState<TrimFeedback>(READY_STATUS)
  const [output, setOutput] = useState<AudioTrimOutputState | null>(null)
  const [busy, setBusy] = useState(false)
  const [committed, setCommitted] = useState(false)
  const outputUrlRef = useRef<string | null>(null)
  const clearOutput = useCallback(() => {
    if (outputUrlRef.current !== null) {
      URL.revokeObjectURL(outputUrlRef.current)
      outputUrlRef.current = null
    }
    setOutput(null)
    setCommitted(false)
  }, [])
  useEffect(
    () => () => {
      if (outputUrlRef.current !== null) URL.revokeObjectURL(outputUrlRef.current)
    },
    [],
  )
  const confirm = useCallback(
    async (range: TrimRange) => {
      setBusy(true)
      setStatus({ state: 'idle', text: '正在本机裁剪合成音频…' })
      const result = await performAudioTrim(range, onDerive)
      if (!result.ok) {
        setStatus({ state: 'error', text: `裁剪失败：${result.reason}` })
        setBusy(false)
        return
      }
      if (outputUrlRef.current !== null) URL.revokeObjectURL(outputUrlRef.current)
      outputUrlRef.current = result.output.url
      setOutput(result.output)
      setCommitted(true)
      setStatus({
        state: 'ok',
        text: `已生成裁剪音频 audio-trim-1：${result.output.sampleCount} 采样；原始音频 audio-1 与 media:audio:pace 保留`,
      })
      setBusy(false)
    },
    [onDerive],
  )
  const cancel = useCallback(
    (afterReset: () => void) => {
      clearOutput()
      setStatus(CANCELLED_STATUS)
      afterReset()
    },
    [clearOutput],
  )
  return { status, setStatus, output, busy, committed, confirm, cancel, clearOutput }
}

type SelectionController = ReturnType<typeof useTrimSelection>
type PlaybackController = ReturnType<typeof useTrimPlayback>
type TrimJobController = ReturnType<typeof useAudioTrimJob>

export function useAudioTrimActions(
  audioRef: RefObject<HTMLAudioElement | null>,
  selection: SelectionController,
  playback: PlaybackController,
  job: TrimJobController,
) {
  const handleRangeChange = (next: TrimRange): void => {
    playback.pause()
    job.clearOutput()
    selection.apply(next)
    job.setStatus(READY_STATUS)
  }
  const handleTimeInput = (field: 'start' | 'end', raw: string): void => {
    playback.pause()
    const result = selection.handleTimeInput(field, raw)
    if (!result.ok) {
      job.setStatus({ state: 'error', text: `拒绝裁剪范围：${result.reason}，选区保持不变` })
      return
    }
    job.clearOutput()
    job.setStatus(READY_STATUS)
  }
  const handleSeek = (time: number): void => {
    const audio = audioRef.current
    if (audio) audio.currentTime = time
    selection.setCurrent(time)
  }
  const handlePlay = (): void => {
    if (playback.playing) {
      playback.pause()
      job.setStatus({ state: 'ok', text: '已暂停播放，选区保持不变' })
      return
    }
    const { start, end } = selection.selection
    const started = playback.start(start, end, selection.setCurrent, () => {
      job.setStatus({ state: 'ok', text: `已在选区终点 ${end.toFixed(2)} s 停止` })
    })
    if (started) {
      job.setStatus({
        state: 'ok',
        text: `从选区起点 ${start.toFixed(2)} s 播放，将在 ${end.toFixed(2)} s 停止`,
      })
    } else {
      job.setStatus({ state: 'error', text: '播放器尚未就绪' })
    }
  }
  const handleConfirm = (): void => {
    playback.pause()
    void job.confirm(selection.selection)
  }
  const handleCancel = (): void => {
    playback.pause()
    job.cancel(selection.reset)
  }
  return { handleRangeChange, handleTimeInput, handleSeek, handlePlay, handleConfirm, handleCancel }
}
