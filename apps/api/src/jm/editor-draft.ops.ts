import { randomUUID } from 'node:crypto'
import { JmError } from './errors.js'
import { requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import type { JmEditorDraftRecord, JmEditorDraftView } from './round-types.js'
import type { JmJsonObject } from './types.js'
import { checkAllowed, failure, hasControlCharacter, recordOf, type JmParsed } from './values.js'

const MAX_DRAFT_BYTES = 1_048_576
const MAX_BASELINE_LENGTH = 1024
const MAX_CHECKPOINT_LENGTH = 200
const MAX_ROUND_KEY_LENGTH = 128

export type SaveDraftInput = {
  task: string
  version: number
  roundKey?: string
  baseline: string
  snapshot: JmJsonObject
  pending: boolean
  editedAt: number
  checkpoint: string
}

function draftInvalid(message: string): JmParsed<never> {
  return failure(false, 'JM_DRAFT_INVALID', message)
}

function parseSnapshot(raw: unknown): JmParsed<JmJsonObject> {
  const record = recordOf(raw)
  if (!record) return draftInvalid('草稿快照必须是对象')
  let bytes: number
  try {
    bytes = Buffer.byteLength(JSON.stringify(record), 'utf8')
  } catch {
    return draftInvalid('草稿快照无法序列化')
  }
  if (bytes > MAX_DRAFT_BYTES) {
    return failure(false, 'JM_DRAFT_TOO_LARGE', '草稿快照不能超过 1MB')
  }
  return { ok: true, value: record as JmJsonObject }
}

function parseDraftRoundKey(raw: unknown): JmParsed<string | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_ROUND_KEY_LENGTH) {
    return draftInvalid('草稿轮次不匹配')
  }
  return { ok: true, value: raw }
}

function parseDraftBaseline(raw: unknown): JmParsed<string> {
  if (typeof raw !== 'string' || raw.length > MAX_BASELINE_LENGTH) {
    return draftInvalid('草稿基线不合法')
  }
  return { ok: true, value: raw }
}

function parseDraftCheckpoint(raw: unknown): JmParsed<string> {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > MAX_CHECKPOINT_LENGTH ||
    hasControlCharacter(raw)
  ) {
    return draftInvalid('草稿检查点不合法')
  }
  return { ok: true, value: raw }
}

function parseEditedAt(raw: unknown): JmParsed<number> {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0) {
    return draftInvalid('草稿编辑时间不合法')
  }
  return { ok: true, value: raw }
}

function parsePending(raw: unknown): JmParsed<boolean> {
  if (raw === undefined) return { ok: true, value: true }
  if (typeof raw !== 'boolean') return draftInvalid('草稿状态不合法')
  return { ok: true, value: raw }
}

function parseDraftTaskIdentity(record: Record<string, unknown>): JmParsed<string> {
  if (typeof record.task !== 'string' || record.task.length === 0 || record.version !== 1) {
    return draftInvalid('草稿版本或任务不合法')
  }
  return { ok: true, value: record.task }
}

function parseDraftPayload(record: Record<string, unknown>): JmParsed<{
  roundKey?: string
  baseline: string
  snapshot: SaveDraftInput['snapshot']
  pending: boolean
  editedAt: number
  checkpoint: string
}> {
  const snapshot = parseSnapshot(record.snapshot)
  if (!snapshot.ok) return snapshot
  const roundKey = parseDraftRoundKey(record.round_key)
  if (!roundKey.ok) return roundKey
  const baseline = parseDraftBaseline(record.baseline)
  if (!baseline.ok) return baseline
  const checkpoint = parseDraftCheckpoint(record.checkpoint)
  if (!checkpoint.ok) return checkpoint
  const editedAt = parseEditedAt(record.edited_at)
  if (!editedAt.ok) return editedAt
  const pending = parsePending(record.pending)
  if (!pending.ok) return pending
  return {
    ok: true,
    value: {
      ...(roundKey.value === undefined ? {} : { roundKey: roundKey.value }),
      baseline: baseline.value,
      snapshot: snapshot.value,
      pending: pending.value,
      editedAt: editedAt.value,
      checkpoint: checkpoint.value,
    },
  }
}

export function parseSaveDraftBody(body: unknown): JmParsed<SaveDraftInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, [
    'task',
    'version',
    'round_key',
    'baseline',
    'snapshot',
    'pending',
    'edited_at',
    'checkpoint',
  ])
  if (!shape.ok) return failure(shape.tampered)
  const task = parseDraftTaskIdentity(record)
  if (!task.ok) return task
  const payload = parseDraftPayload(record)
  if (!payload.ok) return payload
  return { ok: true, value: { task: task.value, version: 1, ...payload.value } }
}

function draftViewOf(record: JmEditorDraftRecord): JmEditorDraftView {
  return {
    id: record.id,
    task: record.taskId,
    round_key: record.roundKey,
    version: record.version,
    baseline: record.baseline,
    snapshot: record.snapshot,
    pending: record.pending,
    edited_at: record.editedAt,
    checkpoint: record.checkpoint,
    saved_at: record.savedAt,
  }
}

export async function readDraft(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<JmEditorDraftView | null> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const draft = await deps.store.draftForTask(task.id, task.roundKey, context.scope)
  return draft === null ? null : draftViewOf(draft)
}

export async function saveDraft(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: SaveDraftInput,
): Promise<JmEditorDraftView> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  if (input.task !== task.id) {
    throw new JmError('JM_DRAFT_TASK_MISMATCH', '草稿任务不匹配', 'invalid_jm_input')
  }
  if (input.roundKey !== undefined && input.roundKey !== task.roundKey) {
    throw new JmError('JM_DRAFT_INVALID', '草稿轮次不匹配', 'invalid_jm_input')
  }
  const draft = await saveRoundDraft(deps, context, task.roundKey, input)
  // 重制期间保留原轮的检查点，但不能将它确认为当前轮的备份。
  const current = await requireReferenceTask(deps.store, taskId, context.scope)
  if (
    draft.roundKey !== task.roundKey ||
    current.roundKey !== task.roundKey ||
    current.roundNumber !== task.roundNumber
  ) {
    throw new JmError('JM_DRAFT_INVALID', '草稿轮次不匹配', 'invalid_jm_input')
  }
  return draftViewOf(draft)
}

async function saveRoundDraft(
  deps: JmOperationDeps,
  context: JmProjectContext,
  roundKey: string,
  input: SaveDraftInput,
): Promise<JmEditorDraftRecord> {
  const existing = await deps.store.draftByCheckpoint(input.task, input.checkpoint, context.scope)
  if (existing) return existing
  const latest = await deps.store.draftForTask(input.task, roundKey, context.scope)
  if (latest && latest.editedAt > input.editedAt) return latest
  const now = deps.now()
  return deps.store.createDraft({
    id: `jmd_${randomUUID()}`,
    taskId: input.task,
    scope: context.scope,
    roundKey,
    version: input.version,
    baseline: input.baseline,
    snapshot: input.snapshot,
    pending: input.pending,
    editedAt: input.editedAt,
    checkpoint: input.checkpoint,
    savedAt: now,
    createdByUserId: context.userId,
    now,
  })
}
