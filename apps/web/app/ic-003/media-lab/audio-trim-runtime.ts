import { sha256Hex } from './browser-media.ts'
import { FIXTURES } from './document.ts'
import { slicePcmWav, type WavSliceResult } from './wav.ts'

export type TrimRange = { start: number; end: number }

export type TrimmedWav = {
  slice: WavSliceResult
  sha256: string
  sourceBytes: number
}

export type AudioTrimOutputState = {
  url: string
  sampleRate: number
  channels: number
  sampleCount: number
  bytes: number
  durationSeconds: number
  sha256: string
}

export async function buildTrimmedWav(range: TrimRange): Promise<TrimmedWav> {
  const response = await fetch(FIXTURES.audio)
  if (!response.ok) throw new Error(`音频加载失败：HTTP ${response.status}`)
  const buffer = await response.arrayBuffer()
  const slice = slicePcmWav(buffer, range.start, range.end)
  return { slice, sha256: await sha256Hex(slice.wav), sourceBytes: buffer.byteLength }
}

export function trackPlayback(
  media: HTMLMediaElement,
  end: number,
  onTime: (time: number) => void,
  onStop: () => void,
): number {
  let frame = 0
  const tick = (): void => {
    if (media.paused) return
    if (media.currentTime >= end - 0.004) {
      media.pause()
      media.currentTime = end
      onTime(end)
      onStop()
      return
    }
    onTime(media.currentTime)
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return frame
}

export function audioTrimOutputText(output: AudioTrimOutputState): string {
  const khz = output.sampleRate % 1000 === 0 ? `${output.sampleRate / 1000} kHz` : `${output.sampleRate} Hz`
  const channels = output.channels === 1 ? '单声道' : `${output.channels} 声道`
  return `WAV ${khz} ${channels} · ${output.durationSeconds.toFixed(2)} 秒 · ${output.sampleCount} 采样 · ${output.bytes} 字节 · sha256 ${output.sha256.slice(0, 12)}…`
}
