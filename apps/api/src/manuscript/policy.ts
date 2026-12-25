import {
  MANUSCRIPT_MAX_CUES,
  MANUSCRIPT_MAX_INSERTIONS,
  type AnalyzeManuscriptInput,
  type CueInput,
  type FinalCueInput,
  type InitManuscriptInput,
  type InsertionInput,
  type ManuscriptSourceInput,
  type ManuscriptTimelineInput,
  type SaveManuscriptInput,
} from './types.ts'

type JsonRecord = Record<string, unknown>

const SOURCE_KEYS = new Set(['format', 'fileName', 'byteSize', 'parsedBy', 'text'])
const TIMELINE_KEYS = new Set(['fps', 'frameCount'])
const CUE_KEYS = new Set(['id', 'fromFrame', 'toFrame', 'text'])
const FINAL_CUE_KEYS = new Set(['id', 'text'])
const INSERTION_KEYS = new Set(['id', 'assetId', 'versionId', 'atSeconds', 'durationSeconds', 'label'])
const INIT_KEYS = new Set(['manuscript', 'timeline', 'recognizedCues', 'finalCues', 'insertions'])
const SAVE_KEYS = new Set([...INIT_KEYS, 'expectedRevision'])
const ANALYZE_KEYS = new Set(['text', 'timeline', 'recognizedCues'])

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function onlyKeys(value: JsonRecord, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => allowed.has(key))
}

function parseSource(value: unknown): ManuscriptSourceInput | undefined {
  if (!isRecord(value) || !onlyKeys(value, SOURCE_KEYS)) return undefined
  const { format, fileName, byteSize, parsedBy, text } = value
  if (
    typeof format !== 'string' ||
    typeof fileName !== 'string' ||
    typeof byteSize !== 'number' ||
    typeof parsedBy !== 'string' ||
    typeof text !== 'string'
  ) {
    return undefined
  }
  return { format, fileName, byteSize, parsedBy, text }
}

function parseTimeline(value: unknown): ManuscriptTimelineInput | undefined {
  if (!isRecord(value) || !onlyKeys(value, TIMELINE_KEYS)) return undefined
  const { fps, frameCount } = value
  if (typeof fps !== 'number' || typeof frameCount !== 'number') return undefined
  return { fps, frameCount }
}

function parseCue(value: unknown): CueInput | undefined {
  if (!isRecord(value) || !onlyKeys(value, CUE_KEYS)) return undefined
  const { id, fromFrame, toFrame, text } = value
  if (typeof fromFrame !== 'number' || typeof toFrame !== 'number' || typeof text !== 'string') {
    return undefined
  }
  if (id !== undefined && typeof id !== 'string') return undefined
  return { ...(id !== undefined ? { id } : {}), fromFrame, toFrame, text }
}

function parseCueList(value: unknown, max: number): CueInput[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) return undefined
  const cues: CueInput[] = []
  for (const item of value) {
    const cue = parseCue(item)
    if (!cue) return undefined
    cues.push(cue)
  }
  return cues
}

function parseFinalCue(value: unknown): FinalCueInput | undefined {
  if (!isRecord(value) || !onlyKeys(value, FINAL_CUE_KEYS)) return undefined
  const { id, text } = value
  if (typeof id !== 'string' || typeof text !== 'string') return undefined
  return { id, text }
}

function parseFinalCueList(value: unknown): FinalCueInput[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MANUSCRIPT_MAX_CUES) return undefined
  const cues: FinalCueInput[] = []
  for (const item of value) {
    const cue = parseFinalCue(item)
    if (!cue) return undefined
    cues.push(cue)
  }
  return cues
}

type InsertionCore = { assetId: string; versionId: string; atSeconds: number }

function parseInsertionCore(value: JsonRecord): InsertionCore | undefined {
  if (typeof value.assetId !== 'string') return undefined
  if (typeof value.versionId !== 'string') return undefined
  if (typeof value.atSeconds !== 'number') return undefined
  return { assetId: value.assetId, versionId: value.versionId, atSeconds: value.atSeconds }
}

function optionalInsertionFields(value: JsonRecord): Omit<InsertionInput, keyof InsertionCore> | undefined {
  const { id, durationSeconds, label } = value
  if (id !== undefined && typeof id !== 'string') return undefined
  if (durationSeconds !== undefined && typeof durationSeconds !== 'number') return undefined
  if (label !== undefined && typeof label !== 'string') return undefined
  return {
    ...(id !== undefined ? { id } : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(label !== undefined ? { label } : {}),
  }
}

function parseInsertion(value: unknown): InsertionInput | undefined {
  if (!isRecord(value) || !onlyKeys(value, INSERTION_KEYS)) return undefined
  const core = parseInsertionCore(value)
  const optional = optionalInsertionFields(value)
  if (!core || !optional) return undefined
  return { ...optional, ...core }
}

function parseInsertionList(value: unknown): InsertionInput[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MANUSCRIPT_MAX_INSERTIONS) return undefined
  const insertions: InsertionInput[] = []
  for (const item of value) {
    const insertion = parseInsertion(item)
    if (!insertion) return undefined
    insertions.push(insertion)
  }
  return insertions
}

function parseCommon(record: JsonRecord): InitManuscriptInput | undefined {
  const manuscript = parseSource(record.manuscript)
  const timeline = parseTimeline(record.timeline)
  const recognizedCues = parseCueList(record.recognizedCues, MANUSCRIPT_MAX_CUES)
  const finalCues = parseFinalCueList(record.finalCues)
  const insertions = parseInsertionList(record.insertions)
  if (!manuscript || !timeline || !recognizedCues || !finalCues || !insertions) return undefined
  return { manuscript, timeline, recognizedCues, finalCues, insertions }
}

export function parseInitManuscriptBody(body: unknown): InitManuscriptInput | undefined {
  if (!isRecord(body) || !onlyKeys(body, INIT_KEYS)) return undefined
  return parseCommon(body)
}

export function parseSaveManuscriptBody(body: unknown): SaveManuscriptInput | undefined {
  if (!isRecord(body) || !onlyKeys(body, SAVE_KEYS)) return undefined
  const { expectedRevision } = body
  if (
    typeof expectedRevision !== 'number' ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0
  ) {
    return undefined
  }
  const common = parseCommon(body)
  if (!common) return undefined
  return { ...common, expectedRevision }
}

export function parseAnalyzeManuscriptBody(body: unknown): AnalyzeManuscriptInput | undefined {
  if (!isRecord(body) || !onlyKeys(body, ANALYZE_KEYS)) return undefined
  const { text, timeline, recognizedCues } = body
  if (typeof text !== 'string') return undefined
  const parsedTimeline = parseTimeline(timeline)
  const cues = parseCueList(recognizedCues, MANUSCRIPT_MAX_CUES)
  if (!parsedTimeline || !cues) return undefined
  return { text, timeline: parsedTimeline, recognizedCues: cues }
}
