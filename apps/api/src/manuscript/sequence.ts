type MatchTag = 'equal' | 'replace' | 'delete' | 'insert'
export type MatchOpcode = [MatchTag, number, number, number, number]

type MatchingBlock = [number, number, number]

type FindInput = {
  a: readonly string[]
  index: ReadonlyMap<string, readonly number[]>
  alo: number
  ahi: number
  blo: number
  bhi: number
}

type BlockList = MatchingBlock[]

function buildIndex(b: readonly string[], autojunk: boolean): Map<string, number[]> {
  const index = new Map<string, number[]>()
  for (let position = 0; position < b.length; position += 1) {
    const item = b[position] ?? ''
    const existing = index.get(item)
    if (existing) existing.push(position)
    else index.set(item, [position])
  }
  if (!autojunk || b.length < 200) return index
  const limit = Math.floor(b.length / 100) + 1
  for (const [item, positions] of index.entries()) {
    if (positions.length > limit) index.delete(item)
  }
  return index
}

function findLongestMatch(input: FindInput): MatchingBlock {
  const { a, index, alo, ahi, blo, bhi } = input
  let bestI = alo
  let bestJ = blo
  let bestSize = 0
  let lengths = new Map<number, number>()
  for (let i = alo; i < ahi; i += 1) {
    const nextLengths = new Map<number, number>()
    for (const j of index.get(a[i] ?? '') ?? []) {
      if (j < blo) continue
      if (j >= bhi) break
      const length = (lengths.get(j - 1) ?? 0) + 1
      nextLengths.set(j, length)
      if (length > bestSize) {
        bestI = i - length + 1
        bestJ = j - length + 1
        bestSize = length
      }
    }
    lengths = nextLengths
  }
  return [bestI, bestJ, bestSize]
}

// Frequent characters cannot anchor an edit, but can extend an adjacent match.
function extendMatch(input: FindInput, b: readonly string[], [i, j, length]: MatchingBlock): MatchingBlock {
  const { a, alo, blo, ahi, bhi } = input
  let left = 0
  while (i - left > alo && j - left > blo && a[i - left - 1] === b[j - left - 1]) left += 1
  let right = length
  while (i + right < ahi && j + right < bhi && a[i + right] === b[j + right]) right += 1
  return [i - left, j - left, left + right]
}

function collectBlocks(a: readonly string[], b: readonly string[], autojunk: boolean): BlockList {
  const index = buildIndex(b, autojunk)
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]]
  const blocks: MatchingBlock[] = []
  while (queue.length > 0) {
    const range = queue.pop()
    if (!range) break
    const [alo, ahi, blo, bhi] = range
    const input = { a, index, alo, ahi, blo, bhi }
    const anchor = findLongestMatch(input)
    const [i, j, size] = autojunk ? extendMatch(input, b, anchor) : anchor
    if (size === 0) continue
    blocks.push([i, j, size])
    if (alo < i && blo < j) queue.push([alo, i, blo, j])
    if (i + size < ahi && j + size < bhi) queue.push([i + size, ahi, j + size, bhi])
  }
  return blocks.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2])
}

function mergeBlocks(blocks: BlockList, aLength: number, bLength: number): BlockList {
  const merged: BlockList = []
  let i = 0
  let j = 0
  let size = 0
  for (const [nextI, nextJ, nextSize] of blocks) {
    if (i + size === nextI && j + size === nextJ) {
      size += nextSize
    } else {
      if (size > 0) merged.push([i, j, size])
      i = nextI
      j = nextJ
      size = nextSize
    }
  }
  if (size > 0) merged.push([i, j, size])
  merged.push([aLength, bLength, 0])
  return merged
}

export function sequenceRatio(a: readonly string[], b: readonly string[], autojunk = false): number {
  const total = a.length + b.length
  if (total === 0) return 1
  const blocks = mergeBlocks(collectBlocks(a, b, autojunk), a.length, b.length)
  const matches = blocks.reduce((sum, block) => sum + block[2], 0)
  return (2 * matches) / total
}

function tagOf(i: number, j: number, ai: number, bj: number): MatchTag | undefined {
  if (i < ai && j < bj) return 'replace'
  if (i < ai) return 'delete'
  if (j < bj) return 'insert'
  return undefined
}

export function sequenceOpcodes(a: readonly string[], b: readonly string[], autojunk = false): MatchOpcode[] {
  const blocks = mergeBlocks(collectBlocks(a, b, autojunk), a.length, b.length)
  const opcodes: MatchOpcode[] = []
  let i = 0
  let j = 0
  for (const [ai, bj, size] of blocks) {
    const tag = tagOf(i, j, ai, bj)
    if (tag) opcodes.push([tag, i, ai, j, bj])
    if (size > 0) opcodes.push(['equal', ai, ai + size, bj, bj + size])
    i = ai + size
    j = bj + size
  }
  return opcodes
}
