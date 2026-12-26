import { JmError } from './errors.ts'

type EndingCompaction = {
  original_segments: number
  base_rate: number
  max_rate: number
}

export type PlannedSegment = {
  index: number
  text: string
  duration: number
  speech_rate: number
  status: 'draft'
  cost: 0
  file: null
  ending_compaction?: EndingCompaction
}

export type SplitScriptInput = {
  text: string
  seconds?: number
  speed?: number
  totalSeconds?: number | null
}

type Chunk = [text: string, words: number]

type SplitParams = {
  text: string
  limit: number
  speed: number
  words: number
  rate: number
}

const SENTENCE_ENDING = /(?:[。！？!?]+|\.(?=\s|$)|\n+)[”’」』）》)\]"']*[ \t\r\n]*/gu

export function weightedCount(text: string): number {
  return text.match(/[\u4e00-\u9fff]|[A-Za-z0-9]+/gu)?.length ?? 0
}

export function sentences(text: string): string[] {
  const parts: string[] = []
  let start = 0
  for (const match of text.matchAll(SENTENCE_ENDING)) {
    const end = (match.index ?? 0) + match[0].length
    const part = text.slice(start, end)
    // Keep a leading list marker with its sentence, but split after numbers in normal prose.
    if (end < text.length && /^\s*[\d０-９]{1,3}\.[ \t]+$/u.test(part)) continue
    if (weightedCount(part) > 0) {
      parts.push(part)
      start = end
    } else if (parts.length > 0) {
      parts[parts.length - 1] += part
      start = end
    }
  }
  const tail = text.slice(start)
  if (weightedCount(tail) > 0) parts.push(tail)
  else if (parts.length > 0) parts[parts.length - 1] += tail
  return parts
}

export function roundHalfEven(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value
  const factor = 10 ** digits
  const scaled = value * factor
  const floor = Math.floor(scaled)
  const rounded = scaled - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(scaled)
  return rounded / factor
}

function splitFailure(message: string): never {
  throw new JmError('JM_PLAN_FAILED', message)
}

function parseSplitBounds(input: SplitScriptInput): {
  text: string
  speed: number
  limit: number
  words: number
} {
  const text = input.text.trim()
  const speed = Number(input.speed ?? 6.3)
  const limit = Math.trunc(Number(input.seconds ?? 30))
  const words = weightedCount(text)
  if (text.length === 0 || words === 0) splitFailure('请先输入或提取口播文案')
  if (!(limit >= 5 && limit <= 30) || !Number.isFinite(speed) || speed < 2 || speed > 9) {
    splitFailure('每段最多5—30秒，语速2—9字/秒')
  }
  return { text, speed, limit, words }
}

function rawTotalOf(input: SplitScriptInput, words: number, speed: number): number {
  const hasTotal = input.totalSeconds !== undefined && input.totalSeconds !== null
  const rawTotal = hasTotal ? Number(input.totalSeconds) : words / speed
  if (!Number.isFinite(rawTotal) || rawTotal <= 0 || rawTotal > 6000) {
    splitFailure('预计总时长须大于0且不超过6000秒')
  }
  return rawTotal
}

function parseParams(input: SplitScriptInput): SplitParams {
  const { text, speed, limit, words } = parseSplitBounds(input)
  const rawTotal = rawTotalOf(input, words, speed)
  if (Math.ceil(rawTotal / limit) > words) {
    splitFailure('文案太短，无法按指定总时长自然分段，请缩短总时长')
  }
  return {
    text,
    limit,
    speed,
    words,
    rate: Math.max(speed * 0.88, Math.min(words / rawTotal, speed * 1.12)),
  }
}

function checkSentenceLengths(parts: readonly string[], params: SplitParams): void {
  const capacity = params.rate * params.limit
  for (const [position, sentence] of parts.entries()) {
    const length = weightedCount(sentence)
    if (length <= capacity + 1e-6) continue
    const needed = Math.ceil(length / params.rate - 1e-6)
    splitFailure(
      `第${position + 1}句按当前语速约需${needed}秒，超过${params.limit}秒上限。` +
        '为避免切断整句话，请在完整意思结束处补句号或换行，或缩短这句话；不会在逗号或句中强行切开。' +
        `句子开头：${sentence.trim().slice(0, 32)}`,
    )
  }
}

function pack(parts: readonly string[], capacity: number): Chunk[] {
  const chunks: Chunk[] = []
  let pending = ''
  let words = 0
  for (const sentence of parts) {
    const length = weightedCount(sentence)
    if (pending.length > 0 && words + length > capacity + 1e-6) {
      chunks.push([pending, words])
      pending = ''
      words = 0
    }
    pending += sentence
    words += length
  }
  if (pending.length > 0) chunks.push([pending, words])
  return chunks
}

type CompactResult = { chunks: Chunk[]; deliveryRate: number; compacted: boolean }

function compactEnding(
  chunks: Chunk[],
  parts: readonly string[],
  rate: number,
  ceiling: number,
  limit: number,
): CompactResult {
  const unchanged = { chunks, deliveryRate: rate, compacted: false }
  const last = chunks[chunks.length - 1]
  if (chunks.length < 2 || !last || sentences(last[0]).length !== 1) return unchanged
  const previous = chunks[chunks.length - 2] as Chunk
  const combined = previous[1] + last[1]
  if (combined <= ceiling * limit + 1e-6) {
    const merged = {
      chunks: [...chunks.slice(0, -2), [previous[0] + last[0], combined] as Chunk],
      deliveryRate: rate,
      compacted: true,
    }
    return merged
  }
  if (!canRepackToDropLast(chunks, parts, rate, ceiling, limit)) return unchanged
  return repackWithoutLast({
    parts,
    target: chunks.length - 1,
    rate,
    ceiling,
    limit,
    unchanged,
  })
}

function capacityRange(rate: number, ceiling: number, limit: number): { low: number; high: number } {
  return { low: Math.floor(rate * limit) + 1, high: Math.floor(ceiling * limit + 1e-6) }
}

function canRepackToDropLast(
  chunks: Chunk[],
  parts: readonly string[],
  rate: number,
  ceiling: number,
  limit: number,
): boolean {
  const { low, high } = capacityRange(rate, ceiling, limit)
  return high >= low && pack(parts, high).length <= chunks.length - 1
}

function repackWithoutLast(input: {
  parts: readonly string[]
  target: number
  rate: number
  ceiling: number
  limit: number
  unchanged: CompactResult
}): CompactResult {
  const { parts, target, rate, ceiling, limit, unchanged } = input
  let { low, high } = capacityRange(rate, ceiling, limit)
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (pack(parts, mid).length <= target) high = mid
    else low = mid + 1
  }
  const repacked = pack(parts, low)
  const last = repacked[repacked.length - 1]
  if (!last || sentences(last[0]).length === 1) return unchanged
  return { chunks: repacked, deliveryRate: low / limit, compacted: true }
}

function pairChoices(
  first: Chunk,
  second: Chunk,
  minWeight: number,
  maxWeight: number,
): { left: string; right: string; leftWords: number; rightWords: number; penalty: number }[] {
  const pair = sentences(first[0] + second[0])
  const choices: { left: string; right: string; leftWords: number; rightWords: number; penalty: number }[] =
    []
  for (let k = 1; k < pair.length; k += 1) {
    const left = pair.slice(0, k).join('')
    const right = pair.slice(k).join('')
    const leftWords = weightedCount(left)
    const rightWords = weightedCount(right)
    if (Math.min(leftWords, rightWords) > minWeight && Math.max(leftWords, rightWords) <= maxWeight) {
      choices.push({ left, right, leftWords, rightWords, penalty: Math.abs(leftWords - rightWords) })
    }
  }
  return choices
}

function mergeInternalChunk(chunks: Chunk[], index: number, ceiling: number, limit: number): boolean {
  const current = chunks[index] as Chunk
  const neighbours = [index - 1, index + 1].filter((candidate) => {
    const other = chunks[candidate] as Chunk
    return other[1] + current[1] <= ceiling * limit + 1e-6
  })
  if (neighbours.length === 0) return false
  const chosen = neighbours.reduce((best, candidate) => {
    const bestWeight = (chunks[best] as Chunk)[1]
    return (chunks[candidate] as Chunk)[1] < bestWeight ? candidate : best
  })
  const start = Math.min(index, chosen)
  const left = chunks[start] as Chunk
  const right = chunks[start + 1] as Chunk
  chunks[start] = [left[0] + right[0], left[1] + right[1]]
  chunks.splice(start + 1, 1)
  return true
}

function rebalancePair(chunks: Chunk[], index: number, rate: number, limit: number): boolean {
  const shortWeight = (chunks[index] as Chunk)[1]
  const choices = [index - 1, index].flatMap((start) =>
    pairChoices(chunks[start] as Chunk, chunks[start + 1] as Chunk, shortWeight, rate * limit).map(
      (choice) => ({ ...choice, start }),
    ),
  )
  const best = choices.reduce<(typeof choices)[number] | undefined>(
    (current, choice) => (current === undefined || choice.penalty < current.penalty ? choice : current),
    undefined,
  )
  if (!best) return false
  chunks.splice(best.start, 2, [best.left, best.leftWords], [best.right, best.rightWords])
  return true
}

function rescueInternalChunks(
  chunks: Chunk[],
  rate: number,
  ceiling: number,
  limit: number,
): { chunks: Chunk[]; adjusted: boolean } {
  const result = [...chunks]
  const initialLength = result.length
  let adjusted = false
  for (let index = initialLength - 2; index >= 1; index -= 1) {
    const current = result[index]
    if (index >= result.length - 1 || !current || current[1] >= rate * 8) continue
    if (mergeInternalChunk(result, index, ceiling, limit)) {
      adjusted = true
      continue
    }
    rebalancePair(result, index, rate, limit)
  }
  return { chunks: result, adjusted }
}

function buildSegments(
  chunks: readonly Chunk[],
  params: SplitParams,
  compaction: {
    deliveryRate: number
    compacted: boolean
    adjusted: boolean
    originalCount: number
    ceiling: number
  },
): PlannedSegment[] {
  return chunks.map(([text, length], position) => {
    const { rate, speed, limit } = params
    const partRate =
      compaction.compacted || compaction.adjusted ? Math.max(compaction.deliveryRate, length / limit) : rate
    const rounded = Math.max(5, Math.min(limit, Math.floor(length / partRate + 0.5)))
    const duration = Math.max(
      rounded,
      Math.ceil(length / (compaction.compacted ? compaction.ceiling : speed * 1.12) - 1e-6),
    )
    const segment: PlannedSegment = {
      index: position + 1,
      text,
      duration,
      speech_rate: roundHalfEven(length / duration, 2),
      status: 'draft',
      cost: 0,
      file: null,
    }
    if (compaction.compacted && position === chunks.length - 1) {
      segment.ending_compaction = {
        original_segments: compaction.originalCount,
        base_rate: roundHalfEven(rate, 4),
        max_rate: roundHalfEven(compaction.ceiling, 4),
      }
    }
    return segment
  })
}

export function splitScript(input: SplitScriptInput): PlannedSegment[] {
  const params = parseParams(input)
  const parts = sentences(params.text)
  checkSentenceLengths(parts, params)
  const capacity = params.rate * params.limit
  const initialChunks = pack(parts, capacity)
  const ceiling = Math.min(params.rate * 1.08, params.speed * 1.12)
  const compactedResult = compactEnding(initialChunks, parts, params.rate, ceiling, params.limit)
  const rescued = rescueInternalChunks(compactedResult.chunks, params.rate, ceiling, params.limit)
  return buildSegments(rescued.chunks, params, {
    deliveryRate: compactedResult.deliveryRate,
    compacted: compactedResult.compacted,
    adjusted: rescued.adjusted,
    originalCount: initialChunks.length,
    ceiling,
  })
}
