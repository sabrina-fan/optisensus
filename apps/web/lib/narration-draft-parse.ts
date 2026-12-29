import { asRecord, type JsonRecord } from './identity-client.ts'
import type { NarrationForm } from './narration-form.ts'
import type {
  NarrationDraftPrompts,
  NarrationDraftSegment,
  NarrationDraftSnapshot,
  ParsedNarrationDraft,
} from './narration-draft-types.ts'
import { isNonEmptyText, isNonNegativeInt, isText } from './narration-parse-primitives.ts'
import { parseShootingMode } from './narration-prompt-parse.ts'
import { fallbackTourSettings, parseTourSettings } from './narration-tour-types.ts'
import type { JmDurationSource } from './narration-types.ts'

const MAX_DRAFT_TEXT = 200_000

function parseParameters(value: unknown): Record<string, string | boolean> | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const result: Record<string, string | boolean> = {}
  for (const [key, raw] of Object.entries(record)) {
    if (typeof raw !== 'string' && typeof raw !== 'boolean') return undefined
    result[key] = raw
  }
  return result
}

function parseDurationSource(value: unknown): JmDurationSource | undefined {
  return value === 'auto' || value === 'text' || value === 'benchmark' ? value : undefined
}

const FORM_TEXT_FIELDS: readonly (readonly [key: string, max: number])[] = [
  ['name', 80],
  ['script', MAX_DRAFT_TEXT],
  ['scene', 20_000],
  ['speed', 64],
  ['expectedSeconds', 64],
  ['libraryId', 128],
  ['modelProfileKey', 128],
]

function hasFormTexts(
  record: Record<string, unknown>,
): record is Record<string, unknown> & { creditBudget?: string } {
  if (record.budgetCny === undefined && record.budget === undefined) return false
  if (record.budget !== undefined && !isText(record.budget, 64)) return false
  if (record.budgetCny !== undefined && !isText(record.budgetCny, 64)) return false
  if (record.creditBudget !== undefined && !isText(record.creditBudget, 64)) return false
  return FORM_TEXT_FIELDS.every(([key, max]) => isText(record[key], max))
}

function parseFormTour(value: unknown): NarrationForm['tourSettings'] | undefined {
  if (value === undefined || value === null) return fallbackTourSettings()
  return parseTourSettings(value)
}

function parseForm(value: unknown): NarrationForm | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (record.kind !== 'narration' && record.kind !== 'tour') return undefined
  const durationSource = parseDurationSource(record.durationSource)
  if (!durationSource) return undefined
  const parameters = parseParameters(record.parameterValues)
  if (!parameters) return undefined
  const tourSettings = parseFormTour(record.tourSettings)
  if (!tourSettings) return undefined
  if (!hasFormTexts(record) || typeof record.timingTouched !== 'boolean') return undefined
  return {
    kind: record.kind,
    tourSettings,
    name: record.name as string,
    script: record.script as string,
    scene: record.scene as string,
    speed: record.speed as string,
    // 旧草稿只有未标币种的 budget，恢复文案后由用户明确填写人民币金额。
    budgetCny: typeof record.budgetCny === 'string' ? record.budgetCny : '',
    creditBudget: record.creditBudget,
    durationSource,
    expectedSeconds: record.expectedSeconds as string,
    timingTouched: record.timingTouched,
    libraryId: record.libraryId as string,
    modelProfileKey: record.modelProfileKey as string,
    parameterValues: parameters,
  }
}

function parseSegments(value: unknown): NarrationDraftSegment[] | undefined {
  if (!Array.isArray(value)) return undefined
  const segments: NarrationDraftSegment[] = []
  for (const item of value) {
    const record = asRecord(item)
    if (!record || !isText(record.text, MAX_DRAFT_TEXT) || !isText(record.duration, 64)) return undefined
    segments.push({ text: record.text, duration: record.duration })
  }
  return segments
}

function parsePromptDrafts(value: unknown): Record<number, string> | undefined {
  if (value === undefined) return {}
  const record = asRecord(value)
  if (!record) return undefined
  const result: Record<number, string> = {}
  for (const [key, raw] of Object.entries(record)) {
    const index = Number(key)
    if (!Number.isSafeInteger(index) || index < 1 || typeof raw !== 'string' || raw.length > 20_000) {
      return undefined
    }
    result[index] = raw
  }
  return result
}

function parsePrompts(value: unknown): NarrationDraftPrompts | null | undefined {
  if (value === undefined || value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const shootingMode = parseShootingMode(record.shootingMode)
  const drafts = parsePromptDrafts(record.promptDrafts)
  if (!shootingMode || !isText(record.wardrobe, 4000) || !drafts) return undefined
  return { shootingMode, wardrobe: record.wardrobe, promptDrafts: drafts }
}

export function parseDraftSnapshot(value: unknown): NarrationDraftSnapshot | undefined {
  const record = asRecord(value)
  if (!record || record.schema !== 1) return undefined
  const form = parseForm(record.form)
  const segments = parseSegments(record.segments)
  const prompts = parsePrompts(record.prompts)
  if (!form || !segments || prompts === undefined) return undefined
  return { schema: 1, form, segments, prompts }
}

function hasDraftIdentity(record: JsonRecord): boolean {
  const fields = [
    [record.id, 128],
    [record.task, 128],
    [record.round_key, 128],
  ] as const
  return fields.every(([value, max]) => isNonEmptyText(value, max))
}

function hasDraftMeta(record: JsonRecord): boolean {
  return (
    record.version === 1 &&
    isText(record.baseline, 1024) &&
    typeof record.pending === 'boolean' &&
    isNonNegativeInt(record.edited_at) &&
    isNonEmptyText(record.checkpoint, 200) &&
    isNonEmptyText(record.saved_at, 64)
  )
}

function parseDraftRecord(record: JsonRecord): ParsedNarrationDraft | undefined {
  if (!hasDraftIdentity(record) || !hasDraftMeta(record)) return undefined
  const snapshot = parseDraftSnapshot(record.snapshot)
  if (!snapshot) return undefined
  return {
    id: record.id as string,
    taskId: record.task as string,
    roundKey: record.round_key as string,
    version: 1,
    baseline: record.baseline as string,
    snapshot,
    pending: record.pending as boolean,
    editedAt: record.edited_at as number,
    checkpoint: record.checkpoint as string,
    savedAt: record.saved_at as string,
  }
}

export function parseDraftValue(value: unknown): ParsedNarrationDraft | undefined {
  const record = asRecord(value)
  return record ? parseDraftRecord(record) : undefined
}

export function parseDraftEnvelope(payload: unknown): ParsedNarrationDraft | null | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !Object.hasOwn(body, 'draft')) return undefined
  if (body.draft === null) return null
  return parseDraftValue(body.draft)
}

export function draftSnapshotToRaw(snapshot: NarrationDraftSnapshot): Record<string, unknown> {
  return {
    schema: 1,
    form: snapshot.form,
    segments: snapshot.segments,
    prompts:
      snapshot.prompts === null
        ? null
        : {
            shootingMode: snapshot.prompts.shootingMode,
            wardrobe: snapshot.prompts.wardrobe,
            promptDrafts: Object.fromEntries(
              Object.entries(snapshot.prompts.promptDrafts).map(([key, value]) => [
                String(Number(key)),
                value,
              ]),
            ),
          },
  }
}
