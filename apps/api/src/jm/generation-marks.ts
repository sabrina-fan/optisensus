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
  build: (record: JmGenerationRecord, nowIso: string) => JmGenerationRecord,
): Promise<void> {
  const now = input.deps.now()
  const nowIso = now.toISOString()
  await input.deps.store.withTaskGenerationLock(input.taskId, input.context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) return
    const state = stateOf(task)
    const record = recordOfAttempt(state, input.attemptId)
    if (!record || !isGenerationActive(record.status)) return
    await tx.saveGenerationState(replaceGenerationRecord(state, build(record, nowIso)), now)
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
  await updateActiveRecord(input, (record, nowIso) => ({
    ...record,
    status: 'uncertain',
    invocationId: input.invocationId === undefined ? record.invocationId : input.invocationId,
    providerRequestId:
      input.providerRequestId === undefined ? record.providerRequestId : input.providerRequestId,
    errorCode: input.code,
    errorMessage: input.message,
    updatedAt: nowIso,
    completedAt: nowIso,
  }))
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
