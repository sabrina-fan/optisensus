import { roundHalfEven, sentences, weightedCount } from '../balanced-segments.ts'
import type { JmSegment } from '../types.ts'
import { detectTheme, explicitArea, pickArea, recommendRoute } from './itinerary.ts'
import { routeProfile } from './routes.ts'
import { isFrozenSegment, segmentDuration, segmentText } from './segment-model.ts'
import type { TourThemeId } from './types.ts'
import { targetShotCount } from './pacing.ts'

function draft(text: string, duration: number): JmSegment {
  return {
    text,
    duration,
    speech_rate: roundHalfEven(weightedCount(text) / duration, 2),
    cost: 0,
    status: 'draft',
    file: null,
  }
}
function combine(rows: JmSegment[]) {
  let best = -1,
    seconds = 31
  for (let i = 1; i < rows.length; i++) {
    const total = segmentDuration(rows[i - 1]!) + segmentDuration(rows[i]!)
    if (total < seconds) {
      best = i - 1
      seconds = total
    }
  }
  if (best < 0) return false
  rows.splice(best, 2, draft(segmentText(rows[best]!) + segmentText(rows[best + 1]!), seconds))
  return true
}
function sentenceArea(theme: TourThemeId, sentence: string, fallback: string) {
  if (fallback && !explicitArea(sentence)) return fallback
  return pickArea(theme, sentence, 0, new Set()).id
}
function linked(theme: TourThemeId, start: string, end: string, text: string, duration: number) {
  return routeProfile(theme, start, end) && recommendRoute(theme, text, duration)
}
function pieces(row: JmSegment, preferred: TourThemeId, state: { theme: TourThemeId }) {
  const text = segmentText(row),
    duration = segmentDuration(row)
  const rate = weightedCount(text) / duration
  let last = '',
    pending = ''
  const groups: string[] = []
  for (const sentence of sentences(text)) {
    const theme = detectTheme(sentence, preferred, state.theme)
    const changed = theme !== state.theme
    const area = sentenceArea(theme, sentence, changed ? '' : last)
    const connected = !changed && linked(theme, last, area, pending + sentence, duration)
    const move = changed || last !== area
    if (move && !connected && weightedCount(pending) / rate >= 9) {
      groups.push(pending)
      pending = ''
    }
    pending += sentence
    last = area
    state.theme = theme
  }
  return finishGroups(groups, pending, rate, row)
}
function finishGroups(groups: string[], pending: string, rate: number, row: JmSegment) {
  if (!groups.length) return [row]
  if (weightedCount(pending) / rate < 8) groups[groups.length - 1] += pending
  else groups.push(pending)
  return groups.length === 1
    ? [row]
    : groups.map((part) => draft(part, Math.max(5, Math.min(30, Math.round(weightedCount(part) / rate)))))
}
export function refineScenes(rows: readonly JmSegment[], preferred: TourThemeId): readonly JmSegment[] {
  if (rows.some((row) => row.manual === true || isFrozenSegment(row) || row.prompt_override)) return rows
  const state = { theme: preferred }
  const budget = Math.max(
    rows.length,
    targetShotCount(rows.reduce((sum, row) => sum + segmentDuration(row), 0)),
  )
  const result = rows.flatMap((row) => pieces(row, preferred, state))
  while (result.length > budget) if (!combine(result)) return rows
  return result.map((row, i) => ({ ...row, index: i + 1 }))
}
