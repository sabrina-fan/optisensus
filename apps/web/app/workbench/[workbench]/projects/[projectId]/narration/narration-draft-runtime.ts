import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import {
  draftStorageKey,
  legacyDraftStorageKey,
  editorBaselineOf,
  removeLocalDraft,
  writeLocalDraft,
} from '../../../../../../lib/narration-draft-model.ts'
import { draftSnapshotToRaw } from '../../../../../../lib/narration-draft-parse.ts'
import type {
  NarrationDraftPrompts,
  NarrationDraftSegment,
  NarrationDraftSnapshot,
  NarrationDraftState,
  ParsedNarrationDraft,
} from '../../../../../../lib/narration-draft-types.ts'
import { saveNarrationDraft } from '../../../../../../lib/narration-round-client.ts'
import type {
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
  NarrationNotice,
  NarrationUpdatePayload,
} from '../../../../../../lib/narration-types.ts'
import {
  BACKUP_DELAY_MS,
  parsedDraftOf,
  snapshotForCurrent,
  type PendingDraft,
} from './narration-draft-helpers.ts'

type DraftPromptsBridge = {
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
  applyDraftSnapshot: (taskId: string, taskVersion: number, prompts: NarrationDraftPrompts) => void
}

type DraftSegmentationBridge = {
  applyDraft: (taskId: string, drafts: NarrationDraftSegment[]) => void
}

export type NarrationDraftOptions = {
  actor: string
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  canWrite: boolean
  currentTask: JmTask | null
  form: NarrationForm
  segmentDrafts: readonly NarrationDraftSegment[]
  promptsState: DraftPromptsBridge
  segmentation: DraftSegmentationBridge
  setCurrentTask: (task: JmTask | null) => void
  setForm: Dispatch<SetStateAction<NarrationForm>>
  setBusy: (busy: boolean) => void
  setFormError: (message: string | null) => void
  setNotice: (notice: NarrationNotice | null) => void
}

type RestoredPrompts = {
  taskId: string
  version: number
  roundKey: string
  prompts: NarrationDraftPrompts
  retry?: Pick<NarrationUpdatePayload, 'prompt_edits' | 'shooting_mode' | 'wardrobe'>
}

export type NarrationDraftController = {
  status: NarrationDraftState
  conflict: boolean
  openTask: (taskId: string) => Promise<void>
  markDirty: (restored?: RestoredPrompts) => void
  retryPrompts: RestoredPrompts['retry']
  afterExplicitSave: (task: JmTask, hadDraft: boolean) => Promise<void>
  restoreConflict: () => void
  discardConflict: () => void
  reset: () => void
  flush: () => Promise<void>
  hasDraft: () => boolean
}

export type DraftRuntime = {
  pending: PendingDraft | null
  active: { taskId: string; roundKey: string } | null
  conflict: ParsedNarrationDraft | null
  restoredPrompts: RestoredPrompts | null
  timer: ReturnType<typeof setTimeout> | null
  queue: Promise<void>
  lastEdited: number
  openSeq: number
}

export type DraftOptionsRef = MutableRefObject<NarrationDraftOptions>
export type DraftStatusSetter = Dispatch<SetStateAction<NarrationDraftState>>
export type DraftConflictSetter = Dispatch<SetStateAction<boolean>>
export type DraftSetters = { setStatus: DraftStatusSetter; setConflict: DraftConflictSetter }

export function createDraftRuntime(): DraftRuntime {
  return {
    pending: null,
    active: null,
    conflict: null,
    restoredPrompts: null,
    timer: null,
    queue: Promise.resolve(),
    lastEdited: 0,
    openSeq: 0,
  }
}

export function nextEditedAt(runtime: DraftRuntime, floor = 0): number {
  const next = Math.max(Date.now(), runtime.lastEdited + 1, floor + 1)
  runtime.lastEdited = next
  return next
}

export function cancelDraftTimer(runtime: DraftRuntime): void {
  if (runtime.timer !== null) {
    clearTimeout(runtime.timer)
    runtime.timer = null
  }
}

function enqueueDraftSave(
  runtime: DraftRuntime,
  options: NarrationDraftOptions,
  taskId: string,
  body: Record<string, unknown>,
): Promise<ParsedNarrationDraft> {
  const run = async (): Promise<ParsedNarrationDraft> =>
    saveNarrationDraft(options.workspaceId, options.projectId, taskId, body as never)
  const result = runtime.queue.then(run, run)
  runtime.queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

function savedStatusFor(
  runtime: DraftRuntime,
  options: NarrationDraftOptions,
  pending: PendingDraft,
): NarrationDraftState | null {
  const current = options.currentTask
  const matches =
    runtime.pending === null && current?.id === pending.taskId && current.round_key === pending.roundKey
  return matches ? 'backed_up' : null
}

export async function flushPendingDraft(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  setStatus: DraftStatusSetter,
): Promise<void> {
  cancelDraftTimer(runtime)
  const pending = runtime.pending
  if (!pending) return
  runtime.pending = null
  const saved = await enqueueDraftSave(runtime, optionsRef.current, pending.taskId, {
    task: pending.taskId,
    version: 1,
    round_key: pending.roundKey,
    baseline: pending.baseline,
    snapshot: draftSnapshotToRaw(pending.snapshot),
    pending: true,
    edited_at: pending.editedAt,
    checkpoint: pending.checkpoint,
  }).catch(() => null)
  if (!saved) {
    if (!runtime.pending) runtime.pending = pending
    return
  }
  if (savedStatusFor(runtime, optionsRef.current, pending) === 'backed_up') {
    setStatus((previous) => (previous === 'pending' ? 'backed_up' : previous))
  }
}

function scheduleDraftFlush(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  setStatus: DraftStatusSetter,
): void {
  cancelDraftTimer(runtime)
  runtime.timer = setTimeout(() => {
    runtime.timer = null
    void flushPendingDraft(runtime, optionsRef, setStatus)
  }, BACKUP_DELAY_MS)
}

export function applyDraftToEditor(
  runtime: DraftRuntime,
  options: NarrationDraftOptions,
  draft: ParsedNarrationDraft,
  task: JmTask,
): void {
  options.setForm(draft.snapshot.form)
  options.segmentation.applyDraft(task.id, draft.snapshot.segments)
  runtime.restoredPrompts =
    draft.snapshot.prompts === null
      ? null
      : { taskId: task.id, version: task.version, roundKey: task.round_key, prompts: draft.snapshot.prompts }
  if (draft.snapshot.prompts) {
    options.promptsState.applyDraftSnapshot(task.id, task.version, draft.snapshot.prompts)
  }
}

export function pendingPrompts(runtime: DraftRuntime, task: JmTask | null) {
  const restored = runtime.restoredPrompts
  if (
    restored &&
    task &&
    restored.taskId === task.id &&
    restored.version === task.version &&
    restored.roundKey === task.round_key
  )
    return restored
  return null
}

function snapshotWithRestoredPrompts(
  options: NarrationDraftOptions,
  runtime: DraftRuntime,
  task: JmTask,
): NarrationDraftSnapshot {
  return snapshotForCurrent(options, task, pendingPrompts(runtime, task)?.prompts ?? null)
}

export type DraftLocalInput = {
  task: JmTask
  snapshot: NarrationDraftSnapshot
  baseline: string
  editedAt: number
  checkpoint: string
}

export function markDraftLocal(
  runtime: DraftRuntime,
  options: NarrationDraftOptions,
  input: DraftLocalInput,
): PendingDraft {
  const { task, snapshot, baseline, editedAt, checkpoint } = input
  removeLocalDraft(legacyDraftStorageKey(options.workspaceId, options.projectId, task.id, task.round_key))
  const localKey = draftStorageKey(
    options.actor,
    options.workspaceId,
    options.projectId,
    task.id,
    task.round_key,
  )
  const local = parsedDraftOf({
    taskId: task.id,
    roundKey: task.round_key,
    baseline,
    snapshot,
    editedAt,
    checkpoint,
  })
  writeLocalDraft(localKey, local)
  const pending: PendingDraft = {
    taskId: task.id,
    roundKey: task.round_key,
    baseline,
    snapshot,
    editedAt,
    checkpoint,
  }
  runtime.active = { taskId: task.id, roundKey: task.round_key }
  runtime.pending = pending
  return pending
}

export function persistDirtyDraft(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  setStatus: DraftStatusSetter,
): void {
  const opts = optionsRef.current
  const task = opts.currentTask
  if (!task || !opts.canWrite) return
  const snapshot = snapshotWithRestoredPrompts(opts, runtime, task)
  const baseline = editorBaselineOf(task)
  const editedAt = nextEditedAt(runtime)
  const checkpoint = `web-${task.id}-${editedAt}`
  markDraftLocal(runtime, opts, { task, snapshot, baseline, editedAt, checkpoint })
  setStatus('pending')
  scheduleDraftFlush(runtime, optionsRef, setStatus)
}

export function clearDraftOnServer(
  runtime: DraftRuntime,
  options: NarrationDraftOptions,
  task: JmTask,
  snapshot: NarrationDraftSnapshot,
): Promise<void> {
  const baseline = editorBaselineOf(task)
  const editedAt = nextEditedAt(runtime)
  const checkpoint = `web-clear-${task.id}-${editedAt}`
  const cleared = parsedDraftOf({
    taskId: task.id,
    roundKey: task.round_key,
    baseline,
    snapshot,
    editedAt,
    checkpoint,
  })
  removeLocalDraft(legacyDraftStorageKey(options.workspaceId, options.projectId, task.id, task.round_key))
  const localKey = draftStorageKey(
    options.actor,
    options.workspaceId,
    options.projectId,
    task.id,
    task.round_key,
  )
  writeLocalDraft(localKey, { ...cleared, pending: false })
  return enqueueDraftSave(runtime, options, task.id, {
    task: task.id,
    version: 1,
    round_key: task.round_key,
    baseline,
    snapshot: draftSnapshotToRaw(snapshot),
    pending: false,
    edited_at: editedAt,
    checkpoint,
  })
    .then(() => {
      removeLocalDraft(localKey)
    })
    .catch(() => undefined)
}

export function resetDraftRuntime(
  runtime: DraftRuntime,
  setStatus: DraftStatusSetter,
  setConflict: DraftConflictSetter,
): void {
  cancelDraftTimer(runtime)
  runtime.pending = null
  runtime.active = null
  runtime.conflict = null
  runtime.restoredPrompts = null
  setConflict(false)
  setStatus('idle')
}

export function hasDraftRuntime(runtime: DraftRuntime): boolean {
  return runtime.active !== null || runtime.pending !== null || runtime.conflict !== null
}
