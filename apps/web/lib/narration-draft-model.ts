import type { NarrationForm } from './narration-form.ts'
import { parseDraftValue } from './narration-draft-parse.ts'
import type {
  NarrationDraftPrompts,
  NarrationDraftSegment,
  NarrationDraftSnapshot,
  ParsedNarrationDraft,
} from './narration-draft-types.ts'
import type { JmTask } from './narration-types.ts'

const STORAGE_PREFIX = 'optisensus.jm.editor-draft.v1'

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (value === null || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) {
    if (record[key] !== undefined) sorted[key] = canonicalValue(record[key])
  }
  return sorted
}

function hashText(text: string): string {
  let first = 0x811c9dc5
  let second = 0x9e3779b1
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    first = Math.imul(first ^ code, 0x01000193) >>> 0
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0
  }
  return `${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`
}

function baselineSource(task: JmTask): Record<string, unknown> {
  return {
    id: task.id,
    version: task.version,
    round_number: task.round_number,
    round_key: task.round_key,
    name: task.name,
    kind: task.kind,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    credit_budget: task.credit_budget ?? undefined,
    duration_source: task.duration_source,
    expected_seconds: task.expected_seconds,
    shooting_mode: task.shooting_mode,
    wardrobe: task.wardrobe,
    libraryId: task.libraryId,
    libraryName: task.libraryName,
    materialRevision: task.materialRevision,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
    tour_settings: task.tour_settings,
    segments: task.segments,
  }
}

export function editorBaselineOf(task: JmTask): string {
  const text = JSON.stringify(canonicalValue(baselineSource(task)))
  return `jmw1:${hashText(text)}:${task.version}:${task.round_key}`
}

export function snapshotFromState(input: {
  form: NarrationForm
  segments: readonly NarrationDraftSegment[]
  prompts: NarrationDraftPrompts | null
}): NarrationDraftSnapshot {
  return {
    schema: 1,
    form: structuredClone(input.form),
    segments: input.segments.map((row) => ({ text: row.text, duration: row.duration })),
    prompts: input.prompts === null ? null : structuredClone(input.prompts),
  }
}

export function legacyDraftStorageKey(
  workspaceId: string,
  projectId: string,
  taskId: string,
  roundKey: string,
): string {
  return `${STORAGE_PREFIX}:${workspaceId}:${projectId}:${taskId}:${roundKey}`
}

export function draftStorageKey(
  actor: string,
  workspaceId: string,
  projectId: string,
  taskId: string,
  roundKey: string,
): string {
  return `${STORAGE_PREFIX}:${encodeURIComponent(actor)}:${workspaceId}:${projectId}:${taskId}:${roundKey}`
}

function localDraftOf(value: unknown): ParsedNarrationDraft | undefined {
  return parseDraftValue(value)
}

function storageOrNull(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function readLocalDraft(key: string): ParsedNarrationDraft | undefined {
  const storage = storageOrNull()
  if (!storage) return undefined
  try {
    const raw = storage.getItem(key)
    if (!raw) return undefined
    return localDraftOf(JSON.parse(raw) as unknown)
  } catch {
    return undefined
  }
}

export function writeLocalDraft(key: string, draft: ParsedNarrationDraft): void {
  const storage = storageOrNull()
  if (!storage) return
  try {
    storage.setItem(
      key,
      JSON.stringify({
        id: draft.id,
        task: draft.taskId,
        round_key: draft.roundKey,
        version: draft.version,
        baseline: draft.baseline,
        snapshot: draft.snapshot,
        pending: draft.pending,
        edited_at: draft.editedAt,
        checkpoint: draft.checkpoint,
        saved_at: draft.savedAt,
      }),
    )
  } catch {
    // 本地存储不可用时仍保留内存草稿与服务端备份。
  }
}

export function removeLocalDraft(key: string): void {
  const storage = storageOrNull()
  if (!storage) return
  try {
    storage.removeItem(key)
  } catch {
    // 清理失败不影响显式保存。
  }
}

export function newerDraft(
  first: ParsedNarrationDraft | null | undefined,
  second: ParsedNarrationDraft | null | undefined,
): ParsedNarrationDraft | undefined {
  if (!first) return second ?? undefined
  if (!second) return first
  return second.editedAt > first.editedAt ? second : first
}
