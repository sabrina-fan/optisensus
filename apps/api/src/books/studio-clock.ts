import { normalizedText } from './studio-constants.ts'

type TimelineWord = {
  text?: unknown
  simplifiedText?: unknown
  normalizedText?: unknown
  beginMs?: unknown
  endMs?: unknown
}

type TimelineSentence = {
  beginMs?: unknown
  endMs?: unknown
  words?: unknown
}

export type TimelineLike = {
  sentences?: unknown
  text?: unknown
}

export type CharacterClock = {
  char: string
  start: number
  end: number
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function wordChars(word: TimelineWord): string {
  if (typeof word.normalizedText === 'string' && word.normalizedText.length > 0) {
    return normalizedText(word.normalizedText)
  }
  const text =
    typeof word.simplifiedText === 'string'
      ? word.simplifiedText
      : typeof word.text === 'string'
        ? word.text
        : ''
  return normalizedText(text)
}

function pushTimedChars(
  target: CharacterClock[],
  chars: string,
  beginMs: number | null,
  endMs: number | null,
): void {
  const list = Array.from(chars)
  if (list.length === 0) return
  if (beginMs !== null && endMs !== null && endMs > beginMs) {
    const step = (endMs - beginMs) / 1000 / list.length
    for (const [index, char] of list.entries()) {
      const start = beginMs / 1000 + step * index
      target.push({ char, start, end: start + step })
    }
    return
  }
  for (const char of list) target.push({ char, start: Number.NaN, end: Number.NaN })
}

function distributedClocks(clocks: readonly CharacterClock[], duration: number): CharacterClock[] {
  const step = duration / clocks.length
  return clocks.map((clock, index) => ({
    char: clock.char,
    start: step * index,
    end: step * (index + 1),
  }))
}

function isTimed(clock: CharacterClock): boolean {
  return Number.isFinite(clock.start) && Number.isFinite(clock.end)
}

function fillGap(result: CharacterClock[], cursor: number, end: number, duration: number): void {
  const missing = end - cursor
  const previous = cursor > 0 ? result[cursor - 1]! : null
  const next = end < result.length ? result[end]! : null
  const startTime = previous !== null ? previous.end : Math.min(duration, next !== null ? next.start : 0)
  const endTime = next !== null ? next.start : Math.min(duration, startTime + missing * 0.3 + 0.15)
  const step = Math.max(0.001, endTime - startTime) / missing
  for (let offset = 0; offset < missing; offset += 1) {
    const start = startTime + step * offset
    result[cursor + offset] = {
      char: result[cursor + offset]!.char,
      start,
      end: start + step,
    }
  }
}

function fillMissingTiming(clocks: CharacterClock[], duration: number): CharacterClock[] {
  const total = clocks.length
  if (total === 0) return []
  const result = clocks.map((clock) => ({ ...clock }))
  if (!result.some(isTimed)) return distributedClocks(result, duration)
  let cursor = 0
  while (cursor < total) {
    if (isTimed(result[cursor]!)) {
      cursor += 1
      continue
    }
    let end = cursor
    while (end < total && !isTimed(result[end]!)) end += 1
    fillGap(result, cursor, end, duration)
    cursor = end
  }
  return result
}

function applySentenceFallback(
  raw: CharacterClock[],
  sentenceChars: string,
  beginMs: number | null,
  endMs: number | null,
): void {
  if (sentenceChars.length === 0) return
  if (beginMs === null || endMs === null) return
  if (endMs <= beginMs) return
  const total = Array.from(sentenceChars).length
  const startIndex = raw.length - total
  if (startIndex < 0) return
  const step = (endMs - beginMs) / 1000 / Math.max(1, total)
  for (let index = 0; index < total; index += 1) {
    raw[startIndex + index] = {
      char: raw[startIndex + index]!.char,
      start: beginMs / 1000 + step * index,
      end: beginMs / 1000 + step * (index + 1),
    }
  }
}

function applyWords(
  raw: CharacterClock[],
  words: readonly TimelineWord[],
): {
  sentenceChars: string
  valid: boolean
} {
  let sentenceChars = ''
  let valid = false
  for (const word of words) {
    const chars = wordChars(word)
    if (chars.length === 0) continue
    const begin = numberOrNull(word.beginMs)
    const end = numberOrNull(word.endMs)
    if (begin !== null && end !== null && end > begin) valid = true
    pushTimedChars(raw, chars, begin, end)
    sentenceChars += chars
  }
  return { sentenceChars, valid }
}

export function characterClock(timeline: TimelineLike, durationSeconds: number): CharacterClock[] {
  const raw: CharacterClock[] = []
  const sentences = Array.isArray(timeline.sentences) ? timeline.sentences : []
  for (const sentence of sentences as TimelineSentence[]) {
    const words = Array.isArray(sentence.words) ? (sentence.words as TimelineWord[]) : []
    if (words.length === 0) continue
    const { sentenceChars, valid } = applyWords(raw, words)
    if (valid) continue
    applySentenceFallback(raw, sentenceChars, numberOrNull(sentence.beginMs), numberOrNull(sentence.endMs))
  }
  return fillMissingTiming(raw, durationSeconds)
}
