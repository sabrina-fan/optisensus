import type { PunctuationIssue, PunctuationReport } from './types.ts'

const HAN_PATTERN = /\p{Script=Han}/u
const ASCII_PUNCTUATION: Readonly<Record<string, string>> = {
  ',': '，',
  '.': '。',
  '!': '！',
  '?': '？',
  ':': '：',
  ';': '；',
  '(': '（',
  ')': '）',
}

type ParagraphSlice = {
  index: number
  offset: number
  text: string
}

type PairSpec = {
  open: string
  close: string
  kind: 'unpaired-quote' | 'unpaired-bracket'
  label: string
}

const QUOTE_PAIRS: readonly PairSpec[] = [
  { open: '“', close: '”', kind: 'unpaired-quote', label: '中文引号' },
  { open: '‘', close: '’', kind: 'unpaired-quote', label: '中文单引号' },
  { open: '（', close: '）', kind: 'unpaired-bracket', label: '中文括号' },
  { open: '《', close: '》', kind: 'unpaired-bracket', label: '书名号' },
]

function paragraphSlices(text: string): ParagraphSlice[] {
  const slices: ParagraphSlice[] = []
  for (const match of text.matchAll(/[^\r\n]+/gu)) {
    const raw = match[0]
    const trimmed = raw.trim()
    if (trimmed.length === 0) continue
    const offset = (match.index ?? 0) + (raw.length - raw.trimStart().length)
    slices.push({ index: slices.length, offset, text: trimmed })
  }
  return slices
}

export function splitParagraphs(text: string): string[] {
  return paragraphSlices(text).map((slice) => slice.text)
}

function isHanAround(text: string, position: number): boolean {
  const before = position > 0 ? (text[position - 1] ?? '') : ''
  const after = position + 1 < text.length ? (text[position + 1] ?? '') : ''
  return HAN_PATTERN.test(before) || HAN_PATTERN.test(after)
}

type IssueInput = {
  slice: ParagraphSlice
  localIndex: number
  char: string
  kind: PunctuationIssue['kind']
  message: string
  suggestion: string | null
}

function issue(input: IssueInput): PunctuationIssue {
  return {
    index: input.slice.offset + input.localIndex,
    paragraphIndex: input.slice.index,
    char: input.char,
    kind: input.kind,
    message: input.message,
    suggestion: input.suggestion,
  }
}

function asciiIssues(slice: ParagraphSlice): PunctuationIssue[] {
  const issues: PunctuationIssue[] = []
  for (let position = 0; position < slice.text.length; position += 1) {
    const char = slice.text[position] ?? ''
    const suggestion = ASCII_PUNCTUATION[char]
    if (!suggestion || !isHanAround(slice.text, position)) continue
    issues.push(
      issue({
        slice,
        localIndex: position,
        char,
        kind: 'ascii-punctuation',
        message: `中文内容中的英文标点“${char}”建议改为“${suggestion}”。`,
        suggestion,
      }),
    )
  }
  return issues
}

function pairIssues(slice: ParagraphSlice, spec: PairSpec): PunctuationIssue[] {
  const issues: PunctuationIssue[] = []
  const openPositions: number[] = []
  for (let position = 0; position < slice.text.length; position += 1) {
    const char = slice.text[position]
    if (char === spec.open) openPositions.push(position)
    else if (char === spec.close) {
      if (openPositions.length === 0) {
        issues.push(
          issue({
            slice,
            localIndex: position,
            char,
            kind: spec.kind,
            message: `${spec.label}“${spec.open}${spec.close}”没有正确配对。`,
            suggestion: null,
          }),
        )
      } else openPositions.pop()
    }
  }
  for (const position of openPositions) {
    issues.push(
      issue({
        slice,
        localIndex: position,
        char: spec.open,
        kind: spec.kind,
        message: `${spec.label}“${spec.open}${spec.close}”没有正确配对。`,
        suggestion: null,
      }),
    )
  }
  return issues
}

export function analyzePunctuation(text: string): PunctuationReport {
  const issues: PunctuationIssue[] = []
  for (const slice of paragraphSlices(text)) {
    issues.push(...asciiIssues(slice))
    if (!HAN_PATTERN.test(slice.text)) continue
    for (const spec of QUOTE_PAIRS) issues.push(...pairIssues(slice, spec))
  }
  issues.sort((left, right) => left.index - right.index)
  return { issues, clean: issues.length === 0 }
}
