'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  buildTrimmedWav,
  trackPlayback,
  type AudioTrimOutputState,
  type TrimRange,
} from './audio-trim-runtime.ts'
import type { LabNode } from './model.ts'
import type { DeriveInput, DeriveResult } from './document-ops.ts'
import { clamp, normalizeTrimRange, validateTrimInput, type TrimInputResult } from './timing.ts'

type TrimFeedback = { state: 'ok' | 'error' | 'idle'; text: string }

const READY_STATUS: TrimFeedback = {
  state: 'idle',
  text: '拖动选区把手或输入起止时间，然后本机裁剪合成 WAV。',
}
const CANCELLED_STATUS: TrimFeedback = {
  state: 'ok',
  text: '已取消裁剪：原始音频 audio-1 与 media:audio:pace 保持完整，未创建派生节点',
}

export function useTrimSelection(duration: number) {
  const [range, setRangeState] = useState<TrimRange | null>(null)
  const [current, setCurrent] = useState(0)
  const selection = range ?? { start: 0, end: duration > 0 ? duration : 0 }
  const apply = useCallback(
    (next: TrimRange) => {
      if (duration <= 0) return
      const { start, end } = normalizeTrimRange(duration, next)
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
    return { ok: true, output: outputOf(trimmed) }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

function outputOf({ slice, sha256 }: Awaited<ReturnType<typeof buildTrimmedWav>>): AudioTrimOutputState {
  return {
    url: URL.createObjectURL(new Blob([slice.wav], { type: 'audio/wav' })),
    sampleRate: slice.sampleRate,
    channels: slice.channels,
    sampleCount: slice.sampleCount,
    bytes: slice.wav.byteLength,
    durationSeconds: slice.durationSeconds,
    sha256,
  }
}

async function restoreAudioTrim(raw: unknown, digest: string | undefined) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('start' in raw && 'end' in raw) ||
    typeof raw.start !== 'number' ||
    typeof raw.end !== 'number' ||
    !digest
  ) {
    throw new Error('裁剪记录不完整')
  }
  const rebuilt = await buildTrimmedWav({ start: raw.start, end: raw.end })
  if (rebuilt.sha256 !== digest) throw new Error('裁剪音频与已保存的版本不一致')
  return rebuilt
}

function useTrimOutput(
  node: LabNode | undefined,
  digest: string | undefined,
  setStatus: (feedback: TrimFeedback) => void,
) {
  const [output, setOutput] = useState<AudioTrimOutputState | null>(null)
  useEffect(() => {
    if (!node) {
      setOutput(null)
      setStatus(READY_STATUS)
      return
    }
    if (output && output.sha256 === digest) return
    // 会话只保存选区与摘要，重开后须从合成原片重新切片并核对内容。
    let current = true
    void restoreAudioTrim(node.metadata.trim, digest).then(
      (rebuilt) => {
        if (!current) return
        setOutput(outputOf(rebuilt))
        setStatus({ state: 'ok', text: '已核对并恢复裁剪音频，原始音频保留' })
      },
      (error: unknown) => {
        if (!current) return
        setStatus({
          state: 'error',
          text: '恢复失败：' + (error instanceof Error ? error.message : '请检查原片'),
        })
      },
    )
    return () => {
      current = false
    }
  }, [node, digest, output, setStatus])
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url)
    },
    [output],
  )
  return { output, setOutput }
}

export function useAudioTrimJob(
  node: LabNode | undefined,
  digest: string | undefined,
  onDerive: (input: DeriveInput) => DeriveResult,
) {
  const [status, setStatus] = useState<TrimFeedback>(READY_STATUS)
  const { output, setOutput } = useTrimOutput(node, digest, setStatus)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const committed = node !== undefined
  const confirm = useCallback(
    async (range: TrimRange) => {
      if (running.current || committed) return
      running.current = true
      setBusy(true)
      setStatus({ state: 'idle', text: '正在本机裁剪合成音频…' })
      const result = await performAudioTrim(range, onDerive)
      if (!result.ok) {
        setStatus({ state: 'error', text: `裁剪失败：${result.reason}` })
        setBusy(false)
        running.current = false
        return
      }
      setOutput(result.output)
      setStatus({
        state: 'ok',
        text: `已生成裁剪音频 audio-trim-1：${result.output.sampleCount} 采样；原始音频 audio-1 与 media:audio:pace 保留`,
      })
      setBusy(false)
      running.current = false
    },
    [committed, onDerive, setOutput],
  )
  const cancel = () => {
    setStatus(
      committed
        ? {
            state: 'ok',
            text: '已重置选区：原始音频 audio-1 与 media:audio:pace 保留，已创建的裁剪节点保持在图中',
          }
        : CANCELLED_STATUS,
    )
  }
  return { status, setStatus, output, busy, committed, confirm, cancel }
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
    selection.reset()
    job.cancel()
  }
  return { handleRangeChange, handleTimeInput, handleSeek, handlePlay, handleConfirm, handleCancel }
}
