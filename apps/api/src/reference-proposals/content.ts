import { isRecord } from '../mp-003-validation-common.ts'
import { layoutOptionOf } from './layouts.ts'
import type { LayoutKey, ProposalContent, ProposalKind } from './types.ts'

const CONTENT_KEYS = [
  'title',
  'summary',
  'layoutKey',
  'palette',
  'typography',
  'motionNotes',
  'citations',
] as const
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/u

function textBetween(value: unknown, min: number, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length >= min && trimmed.length <= max ? trimmed : undefined
}

function parsePalette(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length < 2 || value.length > 4) return undefined
  const colors: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !HEX_COLOR.test(item)) return undefined
    const normalized = item.toLowerCase()
    if (colors.includes(normalized)) return undefined
    colors.push(normalized)
  }
  return colors
}

function parseTextList(value: unknown, min: number, max: number): string[] | undefined {
  if (!Array.isArray(value) || value.length < min || value.length > max) return undefined
  const items: string[] = []
  for (const item of value) {
    const text = textBetween(item, 1, 120)
    if (text === undefined) return undefined
    items.push(text)
  }
  return items
}

function citationItemOf(item: unknown, frameCount: number): ProposalContent['citations'][number] | undefined {
  if (!isRecord(item)) return undefined
  const keys = Object.keys(item)
  if (keys.length !== 2 || !keys.includes('frameIndex') || !keys.includes('note')) return undefined
  const index = item.frameIndex
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= frameCount) {
    return undefined
  }
  const note = textBetween(item.note, 1, 120)
  return note === undefined ? undefined : { frameIndex: index, note }
}

function parseCitations(
  value: unknown,
  kind: ProposalKind,
  frameCount: number,
): ProposalContent['citations'] | undefined {
  if (!Array.isArray(value)) return undefined
  if (kind === 'layouts') return value.length === 0 ? [] : undefined
  if (value.length < 1 || value.length > 8) return undefined
  const seen = new Set<number>()
  const citations: ProposalContent['citations'] = []
  for (const item of value) {
    const citation = citationItemOf(item, frameCount)
    if (citation === undefined || seen.has(citation.frameIndex)) return undefined
    seen.add(citation.frameIndex)
    citations.push(citation)
  }
  return citations
}

type ContentFields = Omit<ProposalContent, 'citations'>

function contentFieldsOf(value: Record<string, unknown>): ContentFields | undefined {
  const layoutKey = typeof value.layoutKey === 'string' ? value.layoutKey : ''
  if (layoutOptionOf(layoutKey) === undefined) return undefined
  const title = textBetween(value.title, 1, 80)
  const summary = textBetween(value.summary, 1, 400)
  const typography = textBetween(value.typography, 1, 80)
  const palette = parsePalette(value.palette)
  const motionNotes = parseTextList(value.motionNotes, 1, 5)
  if (title === undefined || summary === undefined || typography === undefined) return undefined
  if (palette === undefined || motionNotes === undefined) return undefined
  return { title, summary, layoutKey: layoutKey as LayoutKey, palette, typography, motionNotes }
}

export function parseProposalContent(
  value: unknown,
  kind: ProposalKind,
  frameCount: number,
): ProposalContent | undefined {
  if (!isRecord(value)) return undefined
  const keys = Object.keys(value).filter((key) => key !== 'frame')
  if (keys.length !== CONTENT_KEYS.length || !CONTENT_KEYS.every((key) => keys.includes(key))) {
    return undefined
  }
  const fields = contentFieldsOf(value)
  if (fields === undefined) return undefined
  const citations = parseCitations(value.citations, kind, frameCount)
  if (citations === undefined) return undefined
  return {
    ...fields,
    citations,
    ...(typeof value.frame === 'number' && Number.isSafeInteger(value.frame) && value.frame >= 0
      ? { frame: value.frame }
      : {}),
  }
}

export function applyContentEdit(
  current: ProposalContent,
  changes: Record<string, unknown>,
  kind: ProposalKind,
  frameCount: number,
): ProposalContent | undefined {
  const merged: Record<string, unknown> = { ...current, ...changes }
  return parseProposalContent(merged, kind, frameCount)
}

export function parseModelProposalOutput(output: unknown, frameCount: number): ProposalContent | undefined {
  if (!isRecord(output)) return undefined
  if (isRecord(output.structured)) {
    return parseProposalContent(output.structured, 'reference', frameCount)
  }
  if (typeof output.text !== 'string') return undefined
  try {
    return parseProposalContent(JSON.parse(output.text), 'reference', frameCount)
  } catch {
    return undefined
  }
}
