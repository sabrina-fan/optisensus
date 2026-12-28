import { randomUUID } from 'node:crypto'
import { isUniqueViolation } from '../delivery-failures.js'
import { digestOf } from './canonical.ts'
import { ownerScopeOf } from './http-support.ts'
import type { ScriptVideoHttpScope } from './http-support.ts'
import type { ScriptVideoStore } from './store.ts'
import type {
  ScriptVideoTaskRecord,
  ScriptVideoVersionRecord,
  ScriptVideoOwnerScope,
  ScriptTaskKind,
  ScriptRow,
} from './types.ts'
type TaskContext = {
  scope: ScriptVideoHttpScope
  store: ScriptVideoStore
  version: ScriptVideoVersionRecord
  batchKey: string
}
export function idempotencyKey(context: TaskContext, task: ScriptVideoTaskRecord): string {
  const digest = digestOf({
    workspaceId: context.scope.workspaceId,
    ownerNamespace: context.scope.ownerNamespace,
    projectId: context.scope.projectId,
    ownerUserId: context.scope.userId,
    copyId: task.copyId,
    version: task.version,
    kind: task.kind,
    itemKey: task.itemKey,
    attempt: task.attempt,
    profileKey: task.profileKey,
  })
  return `sv-${digest.slice(0, 60)}`
}

export function taskRequestKey(
  scope: ScriptVideoOwnerScope,
  input: { copyId: string; version: number; kind: ScriptTaskKind; itemKey: string; attempt: number },
): string {
  return `svq-${digestOf({ ...scope, ...input }).slice(0, 60)}`
}

export function rowOf(version: ScriptVideoVersionRecord, itemKey: string): ScriptRow | undefined {
  return version.snapshot.rows.find((row) => row.itemKey === itemKey)
}

function newTask(
  context: TaskContext,
  row: ScriptRow,
  kind: ScriptTaskKind,
  profileKey: string,
  attempt: number,
): ScriptVideoTaskRecord {
  const now = new Date().toISOString()
  const owner = ownerScopeOf(context.scope)
  return {
    id: `svt_${randomUUID()}`,
    scope: owner,
    copyId: context.version.copyId,
    version: context.version.version,
    kind,
    itemKey: row.itemKey,
    status: 'pending',
    attempt,
    profileKey,
    requestKey: taskRequestKey(owner, {
      copyId: context.version.copyId,
      version: context.version.version,
      kind,
      itemKey: row.itemKey,
      attempt,
    }),
    invocationId: null,
    result: { batchKey: context.batchKey },
    errorCode: null,
    errorMessage: null,
    createdByUserId: context.scope.userId,
    createdAt: now,
    updatedAt: now,
  }
}

export async function ensureTask(
  context: TaskContext,
  row: ScriptRow,
  kind: ScriptTaskKind,
  profileKey: string,
): Promise<ScriptVideoTaskRecord> {
  const existing = await context.store.findTask(
    ownerScopeOf(context.scope),
    context.version.copyId,
    context.version.version,
    kind,
    row.itemKey,
  )
  if (existing) return existing
  const record = newTask(context, row, kind, profileKey, 1)
  try {
    return await context.store.createTask(record)
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const raced = await context.store.findTask(
      ownerScopeOf(context.scope),
      context.version.copyId,
      context.version.version,
      kind,
      row.itemKey,
    )
    if (!raced) throw error
    return raced
  }
}
