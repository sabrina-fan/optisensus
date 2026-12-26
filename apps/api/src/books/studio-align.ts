import { characterClock, type CharacterClock, type TimelineLike } from './studio-clock.ts'
import { normalizedText, STUDIO_FPS } from './studio-constants.ts'
import type { StudioCaption } from './studio-types.ts'

type MatchingBlock = { a: number; b: number; size: number }

type MatchRange = { alo: number; ahi: number; blo: number; bhi: number }
type MatchContext = { a: readonly string[]; b2j: Map<string, number[]> }

function collapseBlocks(blocks: MatchingBlock[]): MatchingBlock[] {
  const sorted = [...blocks].sort((left, right) => left.a - right.a || left.b - right.b)
  const collapsed: MatchingBlock[] = []
  for (const block of sorted) {
    const last = collapsed.at(-1)
    if (last && last.a + last.size === block.a && last.b + last.size === block.b) {
      last.size += block.size
    } else {
      collapsed.push({ ...block })
    }
  }
  return collapsed
}

function longestMatch(context: MatchContext, range: MatchRange): MatchingBlock {
  let bestI = range.alo
  let bestJ = range.blo
  let bestSize = 0
  let j2len = new Map<number, number>()
  for (let i = range.alo; i < range.ahi; i += 1) {
    const next = new Map<number, number>()
    const positions = context.b2j.get(context.a[i]!) ?? []
    for (const j of positions) {
      if (j < range.blo) continue
      if (j >= range.bhi) break
      const length = (j2len.get(j - 1) ?? 0) + 1
      next.set(j, length)
      if (length > bestSize) {
        bestI = i - length + 1
        bestJ = j - length + 1
        bestSize = length
      }
    }
    j2len = next
  }
  return { a: bestI, b: bestJ, size: bestSize }
}

function indexPositions(b: readonly string[]): Map<string, number[]> {
  const b2j = new Map<string, number[]>()
  for (let index = 0; index < b.length; index += 1) {
    const char = b[index]!
    const list = b2j.get(char)
    if (list) list.push(index)
    else b2j.set(char, [index])
  }
  return b2j
}

function matchingBlocks(a: readonly string[], b: readonly string[]): MatchingBlock[] {
  const context: MatchContext = { a, b2j: indexPositions(b) }
  const queue: MatchRange[] = [{ alo: 0, ahi: a.length, blo: 0, bhi: b.length }]
  const blocks: MatchingBlock[] = []
  while (queue.length > 0) {
    const range = queue.pop()!
    const found = longestMatch(context, range)
    if (found.size === 0) continue
    blocks.push(found)
    if (range.alo < found.a && range.blo < found.b) {
      queue.push({ alo: range.alo, ahi: found.a, blo: range.blo, bhi: found.b })
    }
    const aEnd = found.a + found.size
    const bEnd = found.b + found.size
    if (aEnd < range.ahi && bEnd < range.bhi) {
      queue.push({ alo: aEnd, ahi: range.ahi, blo: bEnd, bhi: range.bhi })
    }
  }
  return collapseBlocks(blocks)
}

function sequenceRatio(
  a: readonly string[],
  b: readonly string[],
): { ratio: number; blocks: MatchingBlock[] } {
  if (a.length === 0 && b.length === 0) return { ratio: 1, blocks: [] }
  const blocks = matchingBlocks(a, b)
  const matched = blocks.reduce((sum, block) => sum + block.size, 0)
  return { ratio: (2 * matched) / (a.length + b.length), blocks }
}

function splitSentences(script: string): string[] {
  const result: string[] = []
  let buffer = ''
  for (const character of script) {
    if (character === '\n' || character === '\r') {
      if (buffer.trim().length > 0) result.push(buffer.trim())
      buffer = ''
      continue
    }
    buffer += character
    if ('。！？!?；;'.includes(character)) {
      if (buffer.trim().length > 0) result.push(buffer.trim())
      buffer = ''
    }
  }
  if (buffer.trim().length > 0) result.push(buffer.trim())
  return result
}

function splitCaptionPieces(sentence: string): string[] {
  const chars = Array.from(sentence)
  const pieces: string[] = []
  let current = ''
  let normalizedCount = 0
  for (const char of chars) {
    current += char
    if (/[\p{L}\p{N}]/u.test(char)) normalizedCount += 1
    const punctuationEnd = '，、：,:'.includes(char)
    if ((normalizedCount >= 20 || punctuationEnd) && current.trim().length > 0) {
      pieces.push(current.trim())
      current = ''
      normalizedCount = 0
    }
  }
  if (current.trim().length > 0) pieces.push(current.trim())
  return pieces
}

type AlignmentResult =
  | {
      ok: true
      value: {
        captions: StudioCaption[]
        frames: number
        match: number
        anchors: number
        heard: string
      }
    }
  | { ok: false; code: 'BOOK_ALIGNMENT_FAILED' | 'BOOK_ALIGNMENT_ANCHORS'; message: string }

type TimingPoint = { pos: number; time: number }

function timingPoints(blocks: readonly MatchingBlock[], clocks: readonly CharacterClock[]): TimingPoint[] {
  const points: TimingPoint[] = []
  for (const block of blocks) {
    for (let offset = 0; offset < block.size; offset += 1) {
      const clock = clocks[block.b + offset]
      if (!clock) continue
      points.push({ pos: block.a + offset, time: clock.start })
    }
  }
  points.sort((left, right) => left.pos - right.pos)
  return points
}

function interpolateTime(points: readonly TimingPoint[], offset: number, durationSeconds: number): number {
  if (points.length === 0) return 0
  const first = points[0]!
  if (offset <= first.pos) return first.time
  const last = points.at(-1)!
  if (offset >= last.pos) {
    if (offset === last.pos) return last.time
    return Math.min(durationSeconds, last.time + 0.3)
  }
  let previous = first
  for (const point of points) {
    if (point.pos === offset) return point.time
    if (point.pos > offset) {
      const span = point.pos - previous.pos
      if (span <= 0) return point.time
      const factor = (offset - previous.pos) / span
      return previous.time + (point.time - previous.time) * factor
    }
    previous = point
  }
  return last.time
}

type CaptionCursor = { offset: number; lastEnd: number }

function appendCaption(
  captions: StudioCaption[],
  part: string,
  cursor: CaptionCursor,
  timeAt: (offset: number) => number,
  durationSeconds: number,
): void {
  const size = Array.from(normalizedText(part)).length
  if (size === 0) return
  const start = Math.max(cursor.lastEnd, timeAt(cursor.offset))
  let end = Math.max(start + 0.12, timeAt(cursor.offset + size))
  end = Math.max(start, Math.min(durationSeconds, end))
  if (end > start) {
    const from = Math.round(start * STUDIO_FPS)
    const to = Math.max(from + 1, Math.round(end * STUDIO_FPS))
    captions.push({ from, to, text: part })
    cursor.lastEnd = end
  }
  cursor.offset += size
}

function buildCaptions(
  script: string,
  timeAt: (offset: number) => number,
  durationSeconds: number,
): StudioCaption[] {
  const captions: StudioCaption[] = []
  const cursor: CaptionCursor = { offset: 0, lastEnd: 0 }
  for (const sentence of splitSentences(script)) {
    for (const part of splitCaptionPieces(sentence)) {
      appendCaption(captions, part, cursor, timeAt, durationSeconds)
    }
  }
  return captions
}

export function alignScript(
  script: string,
  timeline: TimelineLike,
  durationSeconds: number,
): AlignmentResult {
  const wanted = Array.from(normalizedText(script))
  const clocks = characterClock(timeline, durationSeconds)
  const heard = clocks.map((clock) => clock.char)
  const { ratio, blocks } = sequenceRatio(wanted, heard)
  if (ratio < 0.64) {
    return {
      ok: false,
      code: 'BOOK_ALIGNMENT_FAILED',
      message: '配音与当前文案差异较大，不能绑定。请核对文案或重新生成配音。',
    }
  }
  // 匹配块在原稿上互不重叠，每个有时钟的匹配字位贡献一个锚点。
  const points = timingPoints(blocks, clocks)
  if (points.length < Math.max(6, wanted.length * 0.55)) {
    return {
      ok: false,
      code: 'BOOK_ALIGNMENT_ANCHORS',
      message: '没有找到足够的配音时间锚点，请检查配音。',
    }
  }
  const frames = Math.max(1, Math.ceil(durationSeconds * STUDIO_FPS))
  const captions = buildCaptions(
    script,
    (offset) => interpolateTime(points, offset, durationSeconds),
    durationSeconds,
  )
  if (captions.length === 0) {
    return {
      ok: false,
      code: 'BOOK_ALIGNMENT_ANCHORS',
      message: '没有找到足够的配音时间锚点，请检查配音。',
    }
  }
  const last = captions.at(-1)!
  last.to = Math.max(last.from + 1, frames)
  return {
    ok: true,
    value: {
      captions,
      frames,
      match: Math.round(ratio * 1000) / 1000,
      anchors: points.length,
      heard: heard.join(''),
    },
  }
}
