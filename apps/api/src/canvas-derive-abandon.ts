import { isIdentifier } from './access-policy.js'
import type { Delivery } from './canvas-derive-delivery.js'
import type { DeriveLease } from './canvas-derive-task.js'
import type { DeriveInput } from './canvas-derive-types.js'
import { MP002_PATHS } from './mp-002-contract.js'
import type { TaskRecord } from './task-records.js'
import { isRecord } from './task-service-shared.js'

const eventType = 'canvas.derive.abandon'
const stage = 'cancelled_released'

function writeTarget(value: unknown, expectedStage?: string) {
  if (!isRecord(value) || value.writeStage !== expectedStage) return
  if (Object.keys(value).length !== (expectedStage ? 3 : 2)) return
  const { writeId, contentType } = value
  if (!isIdentifier(writeId) || writeId === '.' || writeId === '..') return
  if (contentType !== 'audio/wav' && contentType !== 'video/mp4') return
  return { writeId, contentType }
}

// finish 只在 usageOf 校验同一执行的用量后进入。与取消终态一起提交，旧单不推断。
export function cancelledWrite({ execution, lease, usage }: Delivery) {
  const { task } = lease
  const output = writeTarget(task.outputJson)
  if (execution.status !== 'cancelled' || execution.output !== undefined || usage !== undefined) return {}
  if (execution.executionId !== task.executionId || execution.usageId !== task.usageId) return {}
  return output ? { outputJson: { ...output, writeStage: stage } } : {}
}

function confirmedCancellation(task: TaskRecord) {
  return (
    task.operation === 'canvas.derive' &&
    task.taskKind === 'canvas_derive' &&
    task.workbench === 'ic' &&
    task.status === 'cancelled' &&
    task.terminalAt !== null &&
    !task.submissionUnknown &&
    task.executionStatus === 'cancelled' &&
    !!task.executionId &&
    !!task.usageId
  )
}

async function eligible(
  input: DeriveInput,
  task: TaskRecord,
  write: NonNullable<ReturnType<typeof writeTarget>>,
) {
  const { tasks } = input
  const events = await tasks.listEvents(task, task.id, 0)
  if (events.some((e) => e.type === eventType && isRecord(e.payload) && e.payload.state === 'confirmed'))
    return false
  const transfers = events.filter((e) => e.type === 'canvas.derive.transfer')
  if (
    !transfers.length ||
    !transfers.every(
      ({ payload }) =>
        isRecord(payload) &&
        isIdentifier(payload.grantId) &&
        payload.writeId === write.writeId &&
        payload.contentType === write.contentType,
    )
  )
    return false
  const rows = await tasks.listReservations(task.id)
  if (rows.some((row) => row.status !== 'released')) return false
  return stillAuthorized(input, task)
}

async function stillAuthorized(input: DeriveInput, task: TaskRecord) {
  const scope = await input.reauthorize()
  return (
    scope.canWrite &&
    scope.userId === task.createdByUserId &&
    scope.ownerNamespace === task.ownerNamespace &&
    scope.workbench === task.workbench &&
    scope.workspaceId === task.workspaceId &&
    input.canvasId === task.projectId
  )
}

async function abandon(input: DeriveInput, task: TaskRecord, writeId: string) {
  const caller = { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId }
  const path = MP002_PATHS.writeGrants + '/' + encodeURIComponent(writeId) + '/abandon'
  const { write } = await input.platform.request('POST', path, caller, {})
  return (
    isRecord(write) &&
    write.writeId === writeId &&
    write.status === 'abandoned' &&
    write.retentionClass === 'result' &&
    write.versionId === undefined &&
    typeof write.abandonedAt === 'string' &&
    Number.isFinite(Date.parse(write.abandonedAt))
  )
}

export async function reconcileCancelledWrite(input: DeriveInput, lease: DeriveLease) {
  const { task } = lease
  if (!confirmedCancellation(task)) return
  const write = writeTarget(task.outputJson, stage)
  if (!write) return
  const record = async (state: 'attempt' | 'confirmed' | 'deferred') => {
    await lease.fence()
    await input.tasks.transaction((tx) => tx.insertEvent(task, task.id, eventType, { state }, new Date()))
  }
  try {
    if (!(await eligible(input, task, write))) return
    await record('attempt')
    const confirmed = await abandon(input, task, write.writeId).catch(() => false)
    await record(confirmed ? 'confirmed' : 'deferred')
  } catch {
    // 丢租、撤权或审计失败均保留原取消结果。下次同单重放再核对，不重派执行。
  }
}
