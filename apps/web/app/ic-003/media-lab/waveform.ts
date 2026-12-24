export const WAVEFORM_BAR_COUNT = 64
export const MAX_WAVEFORM_BYTES = 30 * 1024 * 1024

export type WaveformStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export type WaveformState = {
  key: string
  status: WaveformStatus
  peaks: number[] | null
  duration: number | null
}

export function waveformSourceKey(src: string, storageKey?: string): string {
  return src.length === 0 ? '' : `${storageKey ?? ''}:${src}`
}

export function emptyWaveform(key: string): WaveformState {
  return {
    key,
    status: key.length === 0 ? 'idle' : 'loading',
    peaks: null,
    duration: null,
  }
}

export function activeWaveform(state: WaveformState, key: string): WaveformState {
  if (state.key === key) return state
  return emptyWaveform(key)
}

export function peaksFromChannels(
  channels: readonly Float32Array[],
  barCount = WAVEFORM_BAR_COUNT,
): number[] {
  const length = channels[0]?.length ?? 0
  if (length === 0 || barCount <= 0) return []
  const raw = Array.from({ length: barCount }, (_, index) => {
    const start = Math.floor((index * length) / barCount)
    const end = Math.min(length, Math.max(start + 1, Math.floor(((index + 1) * length) / barCount)))
    let peak = 0
    for (const channel of channels) {
      for (let cursor = start; cursor < end; cursor += 1) {
        const value = Math.abs(channel[cursor] ?? 0)
        if (value > peak) peak = value
      }
    }
    return peak
  })
  const maxPeak = Math.max(...raw, 0.01)
  return raw.map((peak) => Math.max(0.12, Math.min(1, peak / maxPeak)))
}
