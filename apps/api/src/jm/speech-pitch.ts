function fft(signal: { re: Float64Array; im: Float64Array }, inverse: boolean): void {
  const n = signal.re.length
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = signal.re[i]!
      signal.re[i] = signal.re[j]!
      signal.re[j] = tr
      const ti = signal.im[i]!
      signal.im[i] = signal.im[j]!
      signal.im[j] = ti
    }
  }
  let length = 2
  for (; length <= n; length <<= 1) {
    const angle = (2 * Math.PI * (inverse ? 1 : -1)) / length
    const wLenRe = Math.cos(angle)
    const wLenIm = Math.sin(angle)
    for (let i = 0; i < n; i += length) {
      let wRe = 1
      let wIm = 0
      for (let j = 0; j < length / 2; j += 1) {
        const uRe = signal.re[i + j]!
        const uIm = signal.im[i + j]!
        const vRe = signal.re[i + j + length / 2]! * wRe - signal.im[i + j + length / 2]! * wIm
        const vIm = signal.re[i + j + length / 2]! * wIm + signal.im[i + j + length / 2]! * wRe
        signal.re[i + j] = uRe + vRe
        signal.im[i + j] = uIm + vIm
        signal.re[i + j + length / 2] = uRe - vRe
        signal.im[i + j + length / 2] = uIm - vIm
        const nextRe = wRe * wLenRe - wIm * wLenIm
        wIm = wRe * wLenIm + wIm * wLenRe
        wRe = nextRe
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i += 1) {
      signal.re[i] = signal.re[i]! / n
      signal.im[i] = signal.im[i]! / n
    }
  }
}

function quantile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0
  const position = (sorted.length - 1) * fraction
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  const weight = position - lower
  const low = sorted[lower]!
  const high = sorted[upper]!
  return low + (high - low) * weight
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle]!
  return (sorted[middle - 1]! + sorted[middle]!) / 2
}

function frameCorrelation(frame: Float64Array): { max: number; lag: number } {
  const size = 1024
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  let mean = 0
  for (const value of frame) mean += value
  mean /= frame.length
  for (let index = 0; index < frame.length; index += 1) re[index] = frame[index]! - mean
  fft({ re, im }, false)
  for (let index = 0; index < size; index += 1) {
    const magnitude = re[index]! * re[index]! + im[index]! * im[index]!
    re[index] = magnitude
    im[index] = 0
  }
  fft({ re, im }, true)
  const zero = Math.max(re[0]!, 1e-9)
  let best = -Infinity
  let bestLag = 22
  for (let lag = 22; lag <= 105; lag += 1) {
    const value = re[lag]! / zero
    if (value > best) {
      best = value
      bestLag = lag
    }
  }
  return { max: best, lag: bestLag }
}

function samplesOf(audio: Float32Array, start: number, limit: number): number[] {
  const samples: number[] = []
  for (let index = 0; index < limit; index += 2) {
    samples.push(audio[start + index]!)
  }
  return samples
}

function frameWindow(samples: readonly number[], base: number): { frame: Float64Array; energy: number } {
  const frame = new Float64Array(400)
  let mean = 0
  for (let index = 0; index < 400; index += 1) {
    frame[index] = samples[base + index]!
    mean += frame[index]!
  }
  mean /= 400
  let energy = 0
  for (let index = 0; index < 400; index += 1) {
    frame[index] = frame[index]! - mean
    energy += frame[index]! * frame[index]!
  }
  return { frame, energy: Math.sqrt(energy) }
}

function chunkEstimates(samples: readonly number[], estimates: number[]): void {
  if (samples.length < 400) return
  const frames: Float64Array[] = []
  const energies: number[] = []
  for (let base = 0; base + 400 <= samples.length; base += 160) {
    const window = frameWindow(samples, base)
    frames.push(window.frame)
    energies.push(window.energy)
  }
  if (frames.length === 0) return
  const threshold = Math.max(
    quantile(
      [...energies].sort((a, b) => a - b),
      0.3,
    ),
    0.03,
  )
  for (let index = 0; index < frames.length; index += 1) {
    if (energies[index]! <= threshold) continue
    const correlation = frameCorrelation(frames[index]!)
    if (correlation.max > 0.55) {
      estimates.push(8000 / correlation.lag)
    }
  }
}

function collectEstimates(audio: Float32Array, rate: number): number[] {
  const chunkBase = Math.floor(audio.length / 3)
  const remainder = audio.length % 3
  const estimates: number[] = []
  let offset = 0
  for (let chunkIndex = 0; chunkIndex < 3; chunkIndex += 1) {
    const chunkLength = chunkBase + (chunkIndex < remainder ? 1 : 0)
    const start = offset
    offset += chunkLength
    const limit = Math.min(chunkLength, 12 * rate)
    chunkEstimates(samplesOf(audio, start, limit), estimates)
  }
  return estimates
}

export function voicedPitch(audio: Float32Array, rate: number): number | null {
  if (rate !== 16000 || audio.length < rate) return null
  const estimates = collectEstimates(audio, rate)
  if (estimates.length < 40) return null
  return Math.round(median(estimates) * 10) / 10
}

export function pitchNotice(
  current: number | null,
  reference: number | null,
  first: number | null = null,
): string {
  if (!current || !reference) return ''
  const shifts = [reference, first]
    .filter((base): base is number => Boolean(base))
    .map((base) => 12 * Math.log2(current / base))
  if (shifts.length === 0) return ''
  if (Math.min(...shifts) >= 4 || Math.max(...shifts) <= -4) {
    return `本段常用音区较参考音频明显偏${(shifts[0] ?? 0) > 0 ? '高' : '低'}，建议对比试听音色。`
  }
  return ''
}
