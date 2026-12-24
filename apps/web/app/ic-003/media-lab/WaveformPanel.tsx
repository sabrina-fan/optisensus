'use client'

import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { FIXTURES } from './document.ts'
import { PanelHeader, PanelHint } from './PanelChrome.tsx'
import { formatSeconds } from './timing.ts'
import { useWaveform } from './use-waveform.ts'
import { WaveformCanvas } from './WaveformCanvas.tsx'
import type { WaveformState, WaveformStatus } from './waveform.ts'
import styles from './MediaLab.module.css'

type WaveformSource = 'audio' | 'audioAlt'

type SourceConfig = { src: string; storageKey: string; bytes: number; label: string }

const SOURCES: Record<WaveformSource, SourceConfig> = {
  audio: { src: FIXTURES.audio, storageKey: 'audio:pace', bytes: 102444, label: 'pace-sample.wav' },
  audioAlt: {
    src: FIXTURES.audioAlt,
    storageKey: 'audio:pace-alt',
    bytes: 64044,
    label: 'pace-alt.wav',
  },
}

const STATUS_MESSAGES: Record<Exclude<WaveformStatus, 'ready'>, string> = {
  loading: '正在解码合成音频波形…',
  empty: '音频超过 30 MB 上限，已跳过波形解码',
  error: '波形加载失败（仅使用本地合成音频）',
  idle: '未选择音频',
}

function peaksSignature(peaks: readonly number[] | null): string {
  if (peaks === null) return ''
  let hash = 5381
  for (const peak of peaks) {
    hash = ((hash << 5) + hash + Math.round(peak * 1000)) % 2147483647
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function waveformStatusText(state: WaveformStatus, bars: number, signature: string): string {
  if (state === 'ready') return `波形就绪：${bars} 条波形柱，峰值签名 ${signature}`
  return STATUS_MESSAGES[state]
}

function seekTimeFromClick(rect: DOMRect, clientX: number, duration: number): number {
  if (duration <= 0) return 0
  return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration
}

function toggleAudioElement(audio: HTMLAudioElement, onError: (message: string) => void): void {
  if (!audio.paused) {
    audio.pause()
    return
  }
  void audio.play().catch((error: unknown) => {
    onError(`播放失败：${error instanceof Error ? error.message : String(error)}`)
  })
}

function useWaveformPanelState() {
  const [source, setSource] = useState<WaveformSource>('audio')
  const [currentTime, setCurrentTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [switchedFrom, setSwitchedFrom] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const audioRef = useRef<HTMLAudioElement>(null)
  const active = SOURCES[source]
  const waveform = useWaveform(active.src, active.storageKey, active.bytes)
  const duration = waveform.duration ?? 0
  const peaks = waveform.status === 'ready' ? waveform.peaks : null
  const signature = peaksSignature(peaks)
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  useEffect(() => {
    setCurrentTime(0)
    setPlaying(false)
  }, [source])

  const seekTo = (time: number): void => {
    const audio = audioRef.current
    if (audio) audio.currentTime = time
    setCurrentTime(time)
  }
  const handleSeek = (event: MouseEvent<HTMLDivElement>): void => {
    seekTo(seekTimeFromClick(event.currentTarget.getBoundingClientRect(), event.clientX, duration))
  }
  const handleToggle = (): void => {
    const audio = audioRef.current
    if (audio) toggleAudioElement(audio, setMessage)
  }
  const handleSwitch = (): void => {
    audioRef.current?.pause()
    setMessage('')
    setSwitchedFrom(SOURCES[source].label)
    setSource((previous) => (previous === 'audio' ? 'audioAlt' : 'audio'))
  }
  return {
    source,
    active,
    waveform,
    duration,
    peaks,
    signature,
    progressPct,
    currentTime,
    playing,
    setPlaying,
    setCurrentTime,
    switchedFrom,
    message,
    audioRef,
    handleSeek,
    handleToggle,
    handleSwitch,
  }
}

function WaveformView(props: {
  peaks: readonly number[] | null
  progressPct: number
  onSeek: (event: MouseEvent<HTMLDivElement>) => void
}) {
  return (
    <div className={styles.waveformWrap} data-testid="waveform-canvas" onClick={props.onSeek}>
      <WaveformCanvas peaks={props.peaks} progressPct={props.progressPct} className={styles.waveformCanvas} />
    </div>
  )
}

function WaveformToolbar(props: {
  playing: boolean
  ready: boolean
  source: WaveformSource
  currentTime: number
  duration: number
  barCount: number
  onToggle: () => void
  onSwitch: () => void
}) {
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="waveform-play"
        disabled={!props.ready}
        onClick={props.onToggle}
      >
        {props.playing ? '暂停' : '播放'}
      </button>
      <button type="button" className={styles.button} data-testid="waveform-switch" onClick={props.onSwitch}>
        {props.source === 'audio' ? '切换到 pace-alt.wav' : '切回 pace-sample.wav'}
      </button>
      <span className={styles.muted} data-testid="waveform-position">
        {formatSeconds(props.currentTime)} / {formatSeconds(props.duration)}
      </span>
      <span className={styles.badge} data-testid="waveform-bars" data-count={props.barCount}>
        {props.barCount} 条波形柱
      </span>
    </div>
  )
}

function WaveformStatusLines(props: {
  waveform: WaveformState
  signature: string
  barCount: number
  switchedFrom: string | null
  activeLabel: string
  message: string
}) {
  return (
    <>
      <p className={styles.status} data-testid="waveform-status" data-state={props.waveform.status}>
        {waveformStatusText(props.waveform.status, props.barCount, props.signature)}
      </p>
      {props.switchedFrom === null ? null : (
        <p className={styles.status} data-testid="waveform-cleared" data-state="ok">
          音源已从 {props.switchedFrom} 切换到 {props.activeLabel}：旧波形立即清空，不复用旧峰值
        </p>
      )}
      {props.message.length === 0 ? null : (
        <p className={styles.status} data-testid="waveform-message" data-state="error">
          {props.message}
        </p>
      )}
    </>
  )
}

function WaveformAudioElement(props: {
  source: WaveformSource
  audioRef: RefObject<HTMLAudioElement | null>
  onTimeUpdate: (time: number) => void
  onPlay: () => void
  onPause: () => void
  onEnded: () => void
}) {
  return (
    <audio
      key={props.source}
      ref={props.audioRef}
      data-testid="waveform-audio"
      src={SOURCES[props.source].src}
      preload="auto"
      onTimeUpdate={(event) => props.onTimeUpdate(event.currentTarget.currentTime)}
      onPlay={props.onPlay}
      onPause={props.onPause}
      onEnded={props.onEnded}
    />
  )
}

export function WaveformPanel() {
  const panel = useWaveformPanelState()
  const barCount = panel.peaks?.length ?? 0
  return (
    <section
      className={styles.panel}
      data-testid="waveform-panel"
      data-state={panel.waveform.status}
      data-source-key={panel.waveform.key}
      data-peaks-checksum={panel.signature}
      data-current-time={panel.currentTime.toFixed(3)}
    >
      <PanelHeader
        title="2. 音频波形（合成 WAV）"
        meta={
          <>
            当前：{panel.active.label} ·{' '}
            <span data-testid="waveform-duration">{formatSeconds(panel.duration)}</span>
          </>
        }
      />
      <PanelHint>
        浏览器本地解码合成音频，按采样峰值绘制 64 条波形柱；点击波形跳转播放位置，切换音源时立即清空旧峰值。
      </PanelHint>
      <WaveformView peaks={panel.peaks} progressPct={panel.progressPct} onSeek={panel.handleSeek} />
      <WaveformToolbar
        playing={panel.playing}
        ready={panel.waveform.status === 'ready'}
        source={panel.source}
        currentTime={panel.currentTime}
        duration={panel.duration}
        barCount={barCount}
        onToggle={panel.handleToggle}
        onSwitch={panel.handleSwitch}
      />
      <WaveformAudioElement
        source={panel.source}
        audioRef={panel.audioRef}
        onTimeUpdate={panel.setCurrentTime}
        onPlay={() => panel.setPlaying(true)}
        onPause={() => panel.setPlaying(false)}
        onEnded={() => panel.setPlaying(false)}
      />
      <WaveformStatusLines
        waveform={panel.waveform}
        signature={panel.signature}
        barCount={barCount}
        switchedFrom={panel.switchedFrom}
        activeLabel={panel.active.label}
        message={panel.message}
      />
    </section>
  )
}
