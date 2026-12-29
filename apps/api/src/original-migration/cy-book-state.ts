import type { StudioDraft, StudioIdea, StudioState } from '../books/studio.ts'
import { isRecord, recordArray, safeFieldPath, sanitizeValue, stringArray, text } from './util.ts'

const CATEGORIES = ['code', 'mixed', 'live', 'pages'] as const
const STAGES = ['script', 'layout', 'review', 'done'] as const

function categoryOf(value: unknown): StudioIdea['category'] {
  return (CATEGORIES as readonly unknown[]).includes(value) ? (value as StudioIdea['category']) : 'pages'
}

function stageOf(value: unknown): StudioDraft['stage'] {
  return (STAGES as readonly unknown[]).includes(value) ? (value as StudioDraft['stage']) : 'script'
}

function numbers(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is number => typeof item === 'number' && Number.isSafeInteger(item) && item >= 0,
      )
    : []
}

function ideaOf(value: unknown, index: number, fallbackDate: string): StudioIdea {
  const record = isRecord(value) ? value : {}
  return {
    id: text(record.id, `idea-${index + 1}`),
    date: text(record.date, fallbackDate.slice(0, 10)),
    created: text(record.created, fallbackDate),
    generator: text(record.generator, 'legacy-import'),
    salesVerified: record.salesVerified === true,
    title: text(record.title, `idea-${index + 1}`),
    category: categoryOf(record.category),
    script: text(record.script, ''),
    pageRefs: numbers(record.pageRefs),
    referenceIds: stringArray(record.referenceIds),
    adaptation: text(record.adaptation, ''),
    tags: stringArray(record.tags),
    ...(typeof record.researchRun === 'string' ? { researchRun: record.researchRun } : {}),
  }
}

function draftOf(value: unknown, index: number, fallbackDate: string): StudioDraft {
  const record = isRecord(value) ? value : {}
  return {
    id: text(record.id, `draft-${index + 1}`),
    ideaId: text(record.ideaId, ''),
    title: text(record.title, `draft-${index + 1}`),
    category: categoryOf(record.category),
    script: text(record.script, ''),
    pageRefs: numbers(record.pageRefs),
    referenceIds: stringArray(record.referenceIds),
    adaptation: text(record.adaptation, ''),
    tags: stringArray(record.tags),
    generator: text(record.generator, 'legacy-import'),
    date: text(record.date, fallbackDate.slice(0, 10)),
    created: text(record.created, fallbackDate),
    revision:
      typeof record.revision === 'number' && Number.isSafeInteger(record.revision) ? record.revision : 1,
    stage: stageOf(record.stage),
    audio: null,
    locked: null,
    layoutVersion: typeof record.layoutVersion === 'string' ? record.layoutVersion : null,
    scenes: [],
    layouts: [],
    approved: null,
    exports: [],
    styleIds: stringArray(record.styleIds),
    referenceVideo: null,
    alignmentNotice: null,
    ...(typeof record.researchRun === 'string' ? { researchRun: record.researchRun } : {}),
    ...(isRecord(record.referenceAnalysis)
      ? { referenceAnalysis: sanitizeValue(record.referenceAnalysis).value as Record<string, unknown> }
      : {}),
    ...(isRecord(record.styleAnalysis)
      ? { styleAnalysis: sanitizeValue(record.styleAnalysis).value as Record<string, unknown> }
      : {}),
  }
}

export type NormalizedBookState = {
  readonly state: StudioState
  readonly ideas: number
  readonly drafts: number
  readonly unmappedFields: string[]
  readonly credentialBearing: boolean
}

export function normalizeBookState(book: Record<string, unknown>, updatedAt: string): NormalizedBookState {
  const sanitized = sanitizeValue(book)
  const value = isRecord(sanitized.value) ? sanitized.value : {}
  const ideas = recordArray(value.ideas).map((entry, index) => ideaOf(entry, index, updatedAt))
  const drafts = recordArray(value.drafts).map((entry, index) => draftOf(entry, index, updatedAt))
  const draftIds = new Set(drafts.map((draft) => draft.id))
  const activeDraft =
    typeof value.activeDraft === 'string' && draftIds.has(value.activeDraft)
      ? value.activeDraft
      : (drafts[0]?.id ?? null)
  const state: StudioState = {
    schemaVersion: 1,
    ideas,
    drafts,
    activeDraft,
    updatedAt,
  }
  const unmapped: string[] = []
  for (const key of Object.keys(value)) {
    if (['ideas', 'drafts', 'activeDraft', 'references'].includes(key)) continue
    if (key !== 'title' && key !== 'id' && key !== 'pageCount' && key !== 'created' && key !== 'updated') {
      unmapped.push(safeFieldPath(key))
    }
  }
  return {
    state,
    ideas: ideas.length,
    drafts: drafts.length,
    unmappedFields: [...new Set([...unmapped, ...sanitized.excludedFields])].sort(),
    credentialBearing: sanitized.credentialBearing,
  }
}
