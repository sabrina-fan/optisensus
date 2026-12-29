import { formFromTask } from '../../../../../../lib/narration-form.ts'
import {
  draftStorageKey,
  legacyDraftStorageKey,
  editorBaselineOf,
  newerDraft,
  readLocalDraft,
  removeLocalDraft,
} from '../../../../../../lib/narration-draft-model.ts'
import { fetchNarrationDraft } from '../../../../../../lib/narration-round-client.ts'
import { errorMessageOf, fetchNarrationTask } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { openNotice, restoredNotice, snapshotOfSavedTask } from './narration-draft-helpers.ts'
import {
  applyDraftToEditor,
  cancelDraftTimer,
  clearDraftOnServer,
  flushPendingDraft,
  markDraftLocal,
  nextEditedAt,
  type DraftConflictSetter,
  type DraftOptionsRef,
  type DraftRuntime,
  type DraftSetters,
  type DraftStatusSetter,
  type NarrationDraftOptions,
} from './narration-draft-runtime.ts'
import type { ParsedNarrationDraft } from '../../../../../../lib/narration-draft-types.ts'

async function fetchOpenData(
  opts: NarrationDraftOptions,
  taskId: string,
): Promise<[JmTask, ParsedNarrationDraft | null]> {
  return Promise.all([
    fetchNarrationTask(opts.workspaceId, opts.projectId, taskId),
    fetchNarrationDraft(opts.workspaceId, opts.projectId, taskId).catch(() => null),
  ])
}

function draftForTask(
  draft: ParsedNarrationDraft | null | undefined,
  task: JmTask,
): ParsedNarrationDraft | undefined {
  return draft?.taskId === task.id && draft.roundKey === task.round_key ? draft : undefined
}

function restorableOpen(
  runtime: DraftRuntime,
  opts: NarrationDraftOptions,
  task: JmTask,
  candidate: ParsedNarrationDraft,
  setStatus: DraftStatusSetter,
): NarrationNotice {
  applyDraftToEditor(runtime, opts, candidate, task)
  runtime.active = { taskId: task.id, roundKey: task.round_key }
  runtime.pending = null
  setStatus('restored')
  return restoredNotice(task)
}

function conflictOpen(
  runtime: DraftRuntime,
  task: JmTask,
  candidate: ParsedNarrationDraft,
  setConflict: DraftConflictSetter,
): NarrationNotice {
  runtime.restoredPrompts = null
  runtime.active = null
  runtime.pending = null
  runtime.conflict = candidate
  setConflict(true)
  return openNotice(task)
}

function idleOpen(
  runtime: DraftRuntime,
  task: JmTask,
  candidate: ParsedNarrationDraft | undefined,
  localKey: string,
  setStatus: DraftStatusSetter,
): NarrationNotice {
  runtime.restoredPrompts = null
  runtime.active = null
  runtime.pending = null
  setStatus('idle')
  if (candidate && !candidate.pending) removeLocalDraft(localKey)
  return openNotice(task)
}

type OpenOutcomeContext = {
  runtime: DraftRuntime
  opts: NarrationDraftOptions
  task: JmTask
  candidate: ParsedNarrationDraft | undefined
  localKey: string
  setStatus: DraftStatusSetter
  setConflict: DraftConflictSetter
}

function applyOpenOutcome(ctx: OpenOutcomeContext): NarrationNotice {
  const { runtime, opts, task, candidate, localKey, setStatus, setConflict } = ctx
  if (candidate?.pending && candidate.baseline === editorBaselineOf(task)) {
    return restorableOpen(runtime, opts, task, candidate, setStatus)
  }
  if (candidate?.pending) {
    setStatus('conflict')
    return conflictOpen(runtime, task, candidate, setConflict)
  }
  return idleOpen(runtime, task, candidate, localKey, setStatus)
}

export async function openTaskDraft(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  taskId: string,
  setStatus: DraftStatusSetter,
  setConflict: DraftConflictSetter,
): Promise<void> {
  await flushPendingDraft(runtime, optionsRef, setStatus)
  const opts = optionsRef.current
  const seq = runtime.openSeq + 1
  runtime.openSeq = seq
  opts.setBusy(true)
  opts.setFormError(null)
  opts.setNotice(null)
  try {
    const [task, serverDraft] = await fetchOpenData(opts, taskId)
    if (runtime.openSeq !== seq) return
    removeLocalDraft(legacyDraftStorageKey(opts.workspaceId, opts.projectId, task.id, task.round_key))
    const localKey = draftStorageKey(opts.actor, opts.workspaceId, opts.projectId, task.id, task.round_key)
    const candidate = newerDraft(
      draftForTask(serverDraft, task),
      draftForTask(readLocalDraft(localKey), task),
    )
    opts.setCurrentTask(task)
    opts.setForm(formFromTask(task, opts.models))
    if (candidate) runtime.lastEdited = Math.max(runtime.lastEdited, candidate.editedAt)
    runtime.conflict = null
    setConflict(false)
    opts.setNotice(applyOpenOutcome({ runtime, opts, task, candidate, localKey, setStatus, setConflict }))
  } catch (error) {
    if (runtime.openSeq === seq) {
      opts.setNotice({ tone: 'error', text: errorMessageOf(error) })
    }
  } finally {
    if (runtime.openSeq === seq) opts.setBusy(false)
  }
}

export async function afterExplicitSaveDraft(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  task: JmTask,
  hadDraft: boolean,
  setters: DraftSetters,
): Promise<void> {
  cancelDraftTimer(runtime)
  runtime.pending = null
  runtime.conflict = null
  setters.setConflict(false)
  runtime.restoredPrompts = null
  const opts = optionsRef.current
  removeLocalDraft(draftStorageKey(opts.actor, opts.workspaceId, opts.projectId, task.id, task.round_key))
  runtime.active = null
  if (!hadDraft) {
    setters.setStatus('idle')
    return
  }
  await clearDraftOnServer(runtime, opts, task, snapshotOfSavedTask(task, opts.models))
  setters.setStatus('saved')
}

export function restoreConflictDraft(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  setStatus: DraftStatusSetter,
  setConflict: DraftConflictSetter,
): void {
  const opts = optionsRef.current
  const draft = runtime.conflict
  const task = opts.currentTask
  if (!draft || !task) return
  const baseline = editorBaselineOf(task)
  applyDraftToEditor(runtime, opts, draft, task)
  runtime.conflict = null
  setConflict(false)
  const editedAt = nextEditedAt(runtime, draft.editedAt)
  const checkpoint = `web-restore-${task.id}-${editedAt}`
  markDraftLocal(runtime, opts, {
    task,
    snapshot: draft.snapshot,
    baseline,
    editedAt,
    checkpoint,
  })
  setStatus('restored')
  opts.setNotice(restoredNotice(task))
  void flushPendingDraft(runtime, optionsRef, setStatus)
}

export function discardConflictDraft(
  runtime: DraftRuntime,
  optionsRef: DraftOptionsRef,
  setStatus: DraftStatusSetter,
  setConflict: DraftConflictSetter,
): void {
  const opts = optionsRef.current
  const task = opts.currentTask
  const draft = runtime.conflict
  if (!task || !draft) return
  removeLocalDraft(draftStorageKey(opts.actor, opts.workspaceId, opts.projectId, task.id, task.round_key))
  runtime.conflict = null
  setConflict(false)
  runtime.active = null
  runtime.pending = null
  setStatus('idle')
  void clearDraftOnServer(runtime, opts, task, draft.snapshot)
}
