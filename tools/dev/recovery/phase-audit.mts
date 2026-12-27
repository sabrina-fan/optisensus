import type { JsonRecord } from '../integration/safety.mts'
import { auditTask } from './api-helpers.mts'
import { check, type DrillState } from './state.mts'

type AuditEntry = JsonRecord & {
  readonly name?: unknown
  readonly businessTypes?: unknown
  readonly platformTypes?: unknown
}

async function collectAudit(
  state: DrillState,
  entries: AuditEntry[],
  name: string,
  taskId: string | undefined,
  executionId?: string,
): Promise<void> {
  if (taskId === undefined || taskId.length === 0) return
  const audit = await auditTask(state, taskId, executionId)
  entries.push({ name, taskId, ...audit })
}

function auditIncomplete(entry: AuditEntry): boolean {
  const businessTypes = Array.isArray(entry.businessTypes) ? entry.businessTypes : []
  const platformTypes = Array.isArray(entry.platformTypes) ? entry.platformTypes : []
  const hasExecution = entry.name !== 'approvalRejected'
  return businessTypes.length === 0 || (hasExecution && platformTypes.length === 0)
}

export async function phaseAuditSummary(state: DrillState): Promise<void> {
  const entries: AuditEntry[] = []
  const ids = state.ids
  await collectAudit(state, entries, 'frameJ1', ids.frameJ1, ids.executionJ1)
  await collectAudit(state, entries, 'approvalRejected', ids.taskReject)
  await collectAudit(state, entries, 'approvalApproved', ids.taskApprove, ids.executionApprove)
  await collectAudit(state, entries, 'unconfirmedOutput', ids.frameUnconfirmed, ids.executionUnconfirmed)
  await collectAudit(state, entries, 'duplicateDispatch', ids.frameDup, ids.executionDup)
  await collectAudit(state, entries, 'leaseExpiry', ids.frameLease, ids.executionLease)
  await collectAudit(state, entries, 'cancel', ids.frameCancel, ids.executionCancel)
  await collectAudit(state, entries, 'authExpiry', ids.frameAuth, ids.executionAuth)
  await collectAudit(state, entries, 'timeoutQueue', ids.frameTimeoutQueue, ids.executionTimeoutQueue)
  await collectAudit(state, entries, 'timeoutExecution', ids.frameTimeoutExec, ids.executionTimeoutExec)
  await collectAudit(state, entries, 'timeoutRestart', ids.frameTimeoutRestart, ids.executionTimeoutRestart)
  const incomplete = entries.filter(auditIncomplete)
  check(
    state,
    '关键任务业务与平台审计记录齐全',
    entries.length === 11 && incomplete.length === 0,
    `entries=${entries.length} incomplete=${incomplete.map((entry) => String(entry.name)).join(',')}`,
  )
  state.phases.audit = { status: 'ok', entries }
}
