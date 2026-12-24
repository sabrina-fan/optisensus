export type BeepOffsetResult = {
  offsetMs: number
  offsetsMs: number[]
  peakTimes: number[]
}

type PeakSample = { index: number; amplitude: number }

function findPeakSample(channels: readonly Float32Array[], start: number, end: number): PeakSample {
  let amplitude = 0
  let index = start
  for (let cursor = start; cursor < end; cursor += 1) {
    for (const channel of channels) {
      const value = Math.abs(channel[cursor] ?? 0)
      if (value > amplitude) {
        amplitude = value
        index = cursor
      }
    }
  }
  return { index, amplitude }
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle]!
  return (sorted[middle - 1]! + sorted[middle]!) / 2
}

export function detectBeepOffsetMs(
  channels: readonly Float32Array[],
  sampleRate: number,
  expectedTimes: readonly number[],
  windowSeconds = 0.05,
): BeepOffsetResult {
  if (sampleRate <= 0) throw new Error('音频采样率无效')
  if (channels.length === 0 || expectedTimes.length === 0) throw new Error('缺少可检测的音频信号')
  const offsetsMs: number[] = []
  const peakTimes: number[] = []
  for (const expected of expectedTimes) {
    const start = Math.max(0, Math.round((expected - windowSeconds) * sampleRate))
    const end = Math.min(channels[0]!.length, Math.round((expected + windowSeconds) * sampleRate))
    if (end <= start) throw new Error('音频范围不足')
    const peak = findPeakSample(channels, start, end)
    if (peak.amplitude < 0.01) throw new Error(`未在 ${expected.toFixed(2)} s 附近检测到音频峰值`)
    const peakTime = peak.index / sampleRate
    peakTimes.push(Math.round(peakTime * 100000) / 100000)
    offsetsMs.push(Math.round((peakTime - expected) * 100000) / 100)
  }
  return { offsetMs: Math.round(median(offsetsMs) * 100) / 100, offsetsMs, peakTimes }
}
