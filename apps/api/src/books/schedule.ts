const CN_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatCnTimestamp(date: Date): string {
  const shifted = new Date(date.getTime() + CN_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = pad(shifted.getUTCMonth() + 1)
  const day = pad(shifted.getUTCDate())
  const hour = pad(shifted.getUTCHours())
  const minute = pad(shifted.getUTCMinutes())
  const second = pad(shifted.getUTCSeconds())
  return `${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`
}

function dailySlot(nowMs: number, dailyTime: string): number {
  const [hour, minute] = dailyTime.split(':').map(Number)
  const shifted = new Date(nowMs + CN_OFFSET_MS)
  return Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    (hour ?? 8) - 8,
    minute ?? 0,
    0,
  )
}

export type NextRunInput = {
  dailyEnabled: boolean
  dailyTime: string
  dailyAnchor: string
  createdAt: string
}

export function nextRunAt(input: NextRunInput, now: Date = new Date()): string | null {
  if (!input.dailyEnabled) return null
  const nowMs = now.getTime()
  const slot = dailySlot(nowMs, input.dailyTime)
  if (slot > nowMs) return formatCnTimestamp(new Date(slot))
  const anchorMs = Date.parse(input.dailyAnchor || input.createdAt)
  if (!Number.isNaN(anchorMs) && anchorMs <= slot) return formatCnTimestamp(new Date(slot))
  return formatCnTimestamp(new Date(slot + DAY_MS))
}
