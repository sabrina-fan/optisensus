import { syncPortraitHold } from './generation-portrait.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import {
  isGenerationActive,
  replaceGenerationRecord,
  type JmBudgetIntent,
  type JmGenerationRecord,
} from './generation-types.ts'
import { recordOfAttempt, stateOf } from './generation-view.ts'

export type ActiveRecordInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  attemptId: string
}

type IntentInput = {
  budgetIntent?: JmBudgetIntent | null
}

function nextIntent(record: JmGenerationRecord, input: IntentInput): JmBudgetIntent | null {
  return input.budgetIntent === undefined ? record.budgetIntent : input.budgetIntent
}

function sameIntent(left: JmBudgetIntent | null, right: JmBudgetIntent | null): boolean {
  if (left === right) return true
  if (left === null || right === null) return false
  return JSON.stringify(left) === JSON.stringify(right)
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
    if (!isGenerationActive(next.status))
      await syncPortraitHold(input.deps, input.context, next, input.taskId)
  })
}

export async function markRecordUncertain(
  input: ActiveRecordInput &
    IntentInput & {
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
    const budgetIntent = nextIntent(record, input)
    if (
      record.status === 'uncertain' &&
      record.invocationId === invocationId &&
      record.providerRequestId === providerRequestId &&
      record.errorCode === input.code &&
      record.errorMessage === input.message &&
      sameIntent(record.budgetIntent, budgetIntent)
    ) {
      return null
    }
    return {
      ...record,
      status: 'uncertain',
      invocationId,
      providerRequestId,
      budgetIntent,
      errorCode: input.code,
      errorMessage: input.message,
      updatedAt: nowIso,
      completedAt: nowIso,
    }
  })
}

export async function markRecordFailed(
  input: ActiveRecordInput & IntentInput & { code: string; message: string },
): Promise<void> {
  await updateActiveRecord(input, (record, nowIso) => ({
    ...record,
    status: 'failed',
    budgetIntent: nextIntent(record, input),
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
  input: ActiveRecordInput & IntentInput & { code: string; message: string },
): Promise<void> {
  await updateActiveRecord(input, (record, nowIso) => ({
    ...record,
    status: 'stopped',
    stopRequested: true,
    budgetIntent: nextIntent(record, input),
    errorCode: input.code,
    errorMessage: input.message,
    versionId: null,
    versionNumber: null,
    artifact: null,
    updatedAt: nowIso,
    completedAt: nowIso,
  }))
}
