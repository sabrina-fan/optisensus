import { ConverterBuilder } from 'opencc-js/core'
import * as traditionalToChinese from 'opencc-js/preset/t2cn'
import { codePointLength, roundHalfEven, roundRatio } from './numbers.ts'
import { sequenceOpcodes, sequenceRatio, type MatchOpcode } from './sequence.ts'
import type { AlignmentMode, AlignmentCorrection, RecognizeCue } from './types.ts'

export type ProofreadResult = {
  mode: AlignmentMode
  similarity: number
  autoTexts: string[]
  corrections: AlignmentCorrection[]
}

type CharSpan = readonly [number, number]

const simplify = ConverterBuilder(traditionalToChinese)({ from: 't', to: 'cn' })

function normalizedChars(text: string, offsets?: number[]): string[] {
  const result: string[] = []
  let offset = 0
  for (const char of text) {
    for (const unit of char.normalize('NFKC').toLowerCase()) {
      if (!/[\p{L}\p{N}]/u.test(unit)) continue
      result.push(unit)
      offsets?.push(offset)
    }
    offset += char.length
  }
  return Array.from(simplify(result.join('')))
}

function hasNumberConflict(
  opcodes: readonly MatchOpcode[],
  heard: readonly string[],
  target: readonly string[],
): boolean {
  const chineseNumber = /^[零一二三四五六七八九十百千万]+$/u
  for (const [tag, a, b, x, y] of opcodes) {
    if (tag !== 'replace') continue
    const before = heard.slice(a, b).join('')
    const after = target.slice(x, y).join('')
    if (/\p{Nd}/u.test(before) && /\p{Nd}/u.test(after)) return true
    if (chineseNumber.test(before) && chineseNumber.test(after)) return true
  }
  return false
}

function projectPositions(opcodes: readonly MatchOpcode[]): Map<number, CharSpan> {
  const positions = new Map<number, CharSpan>()
  for (const [tag, a, b, x, y] of opcodes) {
    if (tag !== 'equal' && !(tag === 'replace' && Math.max(b - a, y - x) <= 3)) continue
    for (let i = a; i < b; i += 1) {
      const start = x + roundHalfEven(((i - a) * (y - x)) / (b - a))
      const stop = x + roundHalfEven(((i + 1 - a) * (y - x)) / (b - a))
      positions.set(i, [start, stop])
    }
  }
  return positions
}

function contiguousSpan(entries: readonly (CharSpan | undefined)[]): CharSpan[] | undefined {
  if (entries.length === 0) return undefined
  const spans: CharSpan[] = []
  for (const entry of entries) {
    if (!entry) return undefined
    spans.push(entry)
  }
  for (let index = 1; index < spans.length; index += 1) {
    const previous = spans[index - 1]
    const current = spans[index]
    if (!previous || !current || previous[1] !== current[0]) return undefined
  }
  return spans
}

type CandidateInput = {
  script: string
  target: readonly string[]
  chars: readonly number[]
  span: readonly CharSpan[]
  textChars: readonly string[]
}

type SpanBounds = { start: number; stop: number }

function spanBoundsOf(span: readonly CharSpan[], charCount: number): SpanBounds | undefined {
  const first = span[0]
  const last = span[span.length - 1]
  if (!first || !last) return undefined
  const start = first[0]
  const stop = last[1]
  if (start < 0 || start >= stop || stop > charCount) return undefined
  return { start, stop }
}

function candidateTextOf(input: CandidateInput, bounds: SpanBounds): string | undefined {
  const { script, chars } = input
  const right = bounds.stop < chars.length ? chars[bounds.stop] : script.length
  const from = chars[bounds.start]
  if (from === undefined || right === undefined) return undefined
  const candidate = script.slice(from, right).trim()
  if (codePointLength(candidate) > 32) return undefined
  return /[\r\n]/u.test(candidate) ? undefined : candidate
}

function candidateOf(input: CandidateInput): string | undefined {
  const bounds = spanBoundsOf(input.span, input.chars.length)
  if (!bounds) return undefined
  const candidate = candidateTextOf(input, bounds)
  if (!candidate) return undefined
  const similarity = sequenceRatio(input.textChars, input.target.slice(bounds.start, bounds.stop), true)
  return similarity >= 0.6 ? candidate : undefined
}

function autoTextForCue(
  cue: RecognizeCue,
  cueChars: readonly string[],
  mapped: readonly CharSpan[] | undefined,
  context: { script: string; target: readonly string[]; chars: readonly number[] },
): string {
  if (!mapped) return cue.text
  return candidateOf({ ...context, span: mapped, textChars: cueChars }) ?? cue.text
}

function transcribedResult(
  cues: readonly RecognizeCue[],
  mode: AlignmentMode,
  similarity: number,
): ProofreadResult {
  return {
    mode,
    similarity,
    autoTexts: cues.map((cue) => cue.text),
    corrections: [],
  }
}

function cueSpans(
  cueChars: readonly (readonly string[])[],
  positions: ReadonlyMap<number, CharSpan>,
): (CharSpan[] | undefined)[] {
  const spans: (CharSpan[] | undefined)[] = []
  let offset = 0
  for (const charsOfCue of cueChars) {
    const entries: (CharSpan | undefined)[] = []
    for (let index = 0; index < charsOfCue.length; index += 1) entries.push(positions.get(offset + index))
    offset += charsOfCue.length
    spans.push(contiguousSpan(entries))
  }
  return spans
}

function autoTextsOf(
  cues: readonly RecognizeCue[],
  cueChars: readonly (readonly string[])[],
  spans: readonly (CharSpan[] | undefined)[],
  context: { script: string; target: readonly string[]; chars: readonly number[] },
): string[] {
  const autoTexts: string[] = []
  for (let index = 0; index < cues.length; index += 1) {
    const cue = cues[index]
    if (!cue) continue
    const mapped = spans[index]
    autoTexts.push(autoTextForCue(cue, cueChars[index] ?? [], mapped, context))
  }
  return autoTexts
}

function correctionsOf(cues: readonly RecognizeCue[], autoTexts: readonly string[]): AlignmentCorrection[] {
  const corrections: AlignmentCorrection[] = []
  for (let index = 0; index < cues.length; index += 1) {
    const cue = cues[index]
    const autoText = autoTexts[index]
    if (cue && autoText !== undefined && autoText !== cue.text) {
      corrections.push({ cueId: cue.id, before: cue.text, after: autoText })
    }
  }
  return corrections
}

export function proofread(cues: readonly RecognizeCue[], script: string): ProofreadResult {
  if (script.length === 0) return transcribedResult(cues, 'transcribed', 0)
  const chars: number[] = []
  const targetChars = normalizedChars(script, chars)
  const cueChars = cues.map((cue) => normalizedChars(cue.text))
  const heardChars = cueChars.flat()
  const autojunk = Math.max(heardChars.length, targetChars.length) > 3500
  const opcodes = sequenceOpcodes(heardChars, targetChars, autojunk)
  const matches = opcodes.reduce((sum, [tag, a, b]) => (tag === 'equal' ? sum + b - a : sum), 0)
  const total = heardChars.length + targetChars.length
  const ratio = total === 0 ? 1 : (2 * matches) / total
  if (
    targetChars.length === 0 ||
    targetChars.length !== chars.length ||
    ratio < 0.63 ||
    hasNumberConflict(opcodes, heardChars, targetChars)
  ) {
    return transcribedResult(cues, 'mismatch', roundRatio(ratio))
  }
  const positions = projectPositions(opcodes)
  const context = { script, target: targetChars, chars }
  const autoTexts = autoTextsOf(cues, cueChars, cueSpans(cueChars, positions), context)
  return {
    mode: 'aligned',
    similarity: roundRatio(ratio),
    autoTexts,
    corrections: correctionsOf(cues, autoTexts),
  }
}
