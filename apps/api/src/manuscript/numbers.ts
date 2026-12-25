export function roundHalfEven(value: number): number {
  const lower = Math.floor(value)
  const fraction = value - lower
  if (fraction < 0.5) return lower
  if (fraction > 0.5) return lower + 1
  return lower % 2 === 0 ? lower : lower + 1
}

export function secondsOf(frames: number, fps: number): number {
  return Math.round((frames / fps) * 1_000_000) / 1_000_000
}

export function codePointLength(text: string): number {
  return Array.from(text).length
}

export function roundRatio(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}
