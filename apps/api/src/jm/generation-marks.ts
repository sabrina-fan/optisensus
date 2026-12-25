import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { isGenerationActive, replaceGenerationRecord, type JmGenerationRecord } from './generation-types.ts'
import { recordOfAttempt, stateOf } from './generation-view.ts'

export type ActiveRecordInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  attemptId: string
}

async function updateActiveRecord(
  input: ActiveRecordInput,
  build: (record: JmGenerationRecord, nowIso: string) => JmGenerationRecord | null,
): Promise<void> {
  const now = input.deps.now()
  const nowIso = now.toISOString()
  await input.deps.store.withTaskGenerationLock(input.taskId, input.context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) return
    const state = stateOf(task)
    const record = recordOfAttempt(state, input.attemptId)
    if (!record || !isGenerationActive(record.status)) return
    const next = build(record, nowIso)
    if (next === null) return
    await tx.saveGenerationState(replaceGenerationRecord(state, next), now)
  })
}

export async function markRecordUncertain(
  input: ActiveRecordInput & {
    code: string
    message: string
    invocationId?: string | null
    providerRequestId?: string | null
  },
): Promise<void> {
  await updateActiveRecord(input, (record, nowIso) => {
    const invocationId = input.invocationId === undefined ? record.invocationId : input.invocationId
    const providerRequestId =
      input.providerRequestId === undefined ? record.providerRequestId : input.providerRequestId
    if (
      record.status === 'uncertain' &&
      record.invocationId === invocationId &&
      record.providerRequestId === providerRequestId &&
      record.errorCode === input.code &&
      record.errorMessage === input.message
    ) {
      return null
    }
    return {
      ...record,
      status: 'uncertain',
      invocationId,
      providerRequestId,
      errorCode: input.code,
      errorMessage: input.message,
      updatedAt: nowIso,
      completedAt: nowIso,
    }
  })
}

export async function markRecordFailed(
  input: ActiveRecordInput & { code: string; message: string },
): Promise<void> {
  await updateActiveRecord(input, (record, nowIso) => ({
    ...record,
    status: 'failed',
    errorCode: input.code,
    errorMessage: input.message,
    updatedAt: nowIso,
    completedAt: nowIso,
  }))
}

export async function markRecordReserved(input: ActiveRecordInput & { amount: number }): Promise<void> {
  await updateActiveRecord(input, (record, nowIso) => {
    if (record.reservedAmount !== null) return null
    return { ...record, reservedAmount: input.amount, updatedAt: nowIso }
  })
}

export async function markRecordStopped(
  input: ActiveRecordInput & { code: string; message: string },
): Promise<void> {
  await updateActiveRecord(input, (record, nowIso) => ({
    ...record,
    status: 'stopped',
    stopRequested: true,
    errorCode: input.code,
    errorMessage: input.message,
    versionId: null,
    versionNumber: null,
    artifact: null,
    updatedAt: nowIso,
    completedAt: nowIso,
  }))
}
