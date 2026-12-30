import {
  buildNarrationPayload,
  type NarrationForm,
  type NarrationFormResult,
  type NarrationSnapshot,
} from './narration-form.ts'
import type { ModelCapability } from './model-settings-model.ts'
import type { NarrationDraftSegment } from './narration-draft-types.ts'
import type {
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
  NarrationSegmentInput,
  NarrationUpdatePayload,
} from './narration-types.ts'

function durationValue(raw: string): number {
  const trimmed = raw.trim()
  return trimmed.length === 0 ? Number.NaN : Number(trimmed)
}

function segmentChanged(
  segment: JmTask['segments'][number] | undefined,
  draft: NarrationDraftSegment,
): boolean {
  if (!segment) return true
  const savedText = typeof segment.text === 'string' ? segment.text : ''
  const savedDuration = typeof segment.duration === 'number' ? String(segment.duration) : ''
  return savedText !== draft.text || savedDuration.trim() !== draft.duration.trim()
}

export function segmentsChanged(task: JmTask, drafts: readonly NarrationDraftSegment[]): boolean {
  if (drafts.length !== task.segments.length) return true
  return drafts.some((draft, index) => segmentChanged(task.segments[index], draft))
}

function segmentInputs(drafts: readonly NarrationDraftSegment[]): NarrationSegmentInput[] {
  return drafts.map((row) => ({ text: row.text, duration: durationValue(row.duration) }))
}

function promptEditsOf(
  prompts: JmTaskPrompts | null,
  promptDrafts: Record<number, string>,
): { index: number; text: string }[] | undefined {
  if (!prompts) return undefined
  const edits: { index: number; text: string }[] = []
  for (const segment of prompts.segments) {
    const draft = promptDrafts[segment.index] ?? segment.prompt
    if (draft !== segment.prompt) edits.push({ index: segment.index, text: draft })
  }
  return edits.length > 0 ? edits : undefined
}

export type NarrationEdits = {
  segmentDrafts: readonly NarrationDraftSegment[]
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
}

type MergeInput = {
  form: NarrationForm
  model: ModelCapability | undefined
  snapshot: NarrationSnapshot | undefined
  currentTask: JmTask
} & (NarrationEdits | { segmentDrafts?: never })

export function buildMergedUpdatePayload(input: MergeInput): NarrationFormResult<NarrationUpdatePayload> {
  const payload = buildNarrationPayload(input.form, input.model, input.snapshot)
  if (!payload.ok) return payload
  if (!input.segmentDrafts) {
    return { ok: true, value: { ...payload.value, expectedVersion: input.currentTask.version } }
  }
  const extras: {
    expectedVersion: number
    segments?: NarrationSegmentInput[]
    prompt_edits?: { index: number; text: string }[]
    shooting_mode?: JmShootingMode
    wardrobe?: string
  } = { expectedVersion: input.currentTask.version }
  if (segmentsChanged(input.currentTask, input.segmentDrafts)) {
    extras.segments = segmentInputs(input.segmentDrafts)
  }
  if (input.prompts?.task.id === input.currentTask.id) {
    const promptEdits = promptEditsOf(input.prompts, input.promptDrafts)
    if (promptEdits) extras.prompt_edits = promptEdits
    if (input.shootingMode !== input.currentTask.shooting_mode) {
      extras.shooting_mode = input.shootingMode
    }
    if (input.wardrobe !== input.currentTask.wardrobe) extras.wardrobe = input.wardrobe
  }
  return { ok: true, value: { ...payload.value, ...extras } }
}
