export { canvasDeriveDigest, type CanvasDeriveInput } from './task-store-derive-input.js'
import { isIdentifier } from './access-policy.js'
import type { MeasuredUsageInput } from './budget-records.js'
import { TaskError } from './task-policy.js'
import { isTerminalTaskStatus, type TaskRecord } from './task-records.js'
import { taskScopeWhere, type Row } from './task-store-codec.js'
import { releaseBudgetInTx } from './task-usage.js'
import type { TaskTx } from './task-store.js'

type Usage = Pick<MeasuredUsageInput, 'executionId' | 'usageId' | 'measured'>
const mutable = new Set([
  'status',
  'submissionUnknown',
  'executionId',
  'executionStatus',
  'usageId',
  'outputJson',
  'errorJson',
  'progress',
  'terminalAt',
  'localAttempts',
  'lastPlatformSeq',
])

function invalid(): never {
  throw new TaskError('INVALID_INPUT', '派生任务状态或回执不合法')
}

// Only compact business checkpoints may survive a restart. Never persist transfer grants or upstream payloads.
const fields = new Set([
  'stage',
  'phase',
  'writeId',
  'writeStage',
  'writeStatus',
  'nodeId',
  'edgeId',
  'versionId',
  'assetId',
  'objectVersion',
  'sha256',
  'byteSize',
  'contentType',
  'durationMs',
  'width',
  'height',
  'output',
  'outputVersionId',
  'outputAssetId',
  'outputSha256',
  'outputByteSize',
  'outputObjectVersion',
  'outputContentType',
  'deliveredVersion',
  'canvasVersion',
  'deliveryVersion',
  'requestDigest',
  'sourceVersionId',
  'sourceSha256',
  'operation',
  'code',
  'retryable',
  'status',
  'format',
  'kind',
  'digest',
  'version',
  'state',
  'executionId',
  'usageId',
  'assetVersionId',
  'completed',
  'delivered',
  'submitted',
])
function safeMetadata(value: unknown, depth = 0): boolean {
  if (depth > 3) return false
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return true
  if (typeof value === 'string')
    return /^[A-Za-z0-9.:_+=-]{1,512}$/u.test(value) || /^(audio|video)\/[a-z0-9.+-]+$/u.test(value)
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false
  return Object.entries(value).every(([key, v]) => fields.has(key) && safeMetadata(v, depth + 1))
}

function checkReceipt(task: TaskRecord, data: Row) {
  if ('executionStatus' in data && data.executionStatus !== null && !isIdentifier(data.executionStatus))
    invalid()
  for (const key of ['executionId', 'usageId'] as const) {
    if (!(key in data)) continue
    if (data[key] !== null && !isIdentifier(data[key])) invalid()
    if (task[key] !== null && data[key] !== task[key]) invalid()
  }
}

function checkState(task: TaskRecord, data: Row) {
  if ('status' in data && !isIdentifier(data.status)) invalid()
  if ('submissionUnknown' in data && typeof data.submissionUnknown !== 'boolean') invalid()
  if ((task.executionId || task.submissionUnknown) && data.status === 'ready') invalid()
}

function checkPatch(task: TaskRecord, data: Row) {
  if (Object.keys(data).some((key) => !mutable.has(key))) invalid()
  checkReceipt(task, data)
  checkState(task, data)
  for (const key of ['outputJson', 'errorJson']) {
    if (key in data && !safeMetadata(data[key])) invalid()
  }
  if (isTerminalTaskStatus(task.status) && Object.keys(data).some((k) => k !== 'usageId')) invalid()
}

function checkUsage(task: TaskRecord, usage?: Usage) {
  if (usage && task.status !== 'succeeded' && task.executionStatus !== 'succeeded') invalid()
  if (task.status === 'cancelled' && task.executionStatus === 'succeeded') invalid()
  if (usage && (usage.executionId !== task.executionId || usage.usageId !== task.usageId)) invalid()
}

async function account(tx: TaskTx, task: TaskRecord, now: Date, usage?: Usage) {
  checkUsage(task, usage)
  const rows = await tx.listReservations(task.id)
  if (!rows.length) return
  if (
    rows.some(
      (r) =>
        r.userId !== task.createdByUserId ||
        r.projectId !== task.projectId ||
        r.workspaceId !== task.workspaceId ||
        r.workbench !== task.workbench ||
        r.ownerNamespace !== task.ownerNamespace,
    )
  )
    invalid()
  if (usage) {
    const result = await tx.settleBudget(task.id, { ...usage, scope: task, now })
    if (result.kind === 'already_settled') return
    if (result.kind === 'settled') {
      await tx.insertEvent(
        task,
        task.id,
        'task.budget_settled',
        { executionId: task.executionId, usageId: task.usageId },
        now,
      )
      return
    }
  } else if (task.status !== 'succeeded' && task.executionStatus !== 'succeeded') {
    await releaseBudgetInTx(tx, task, task.id, 'canvas.derive:' + task.status, now)
    return
  }
  if (!rows.some((row) => row.status === 'reserved')) return
  const events = await tx.listEvents(task, task.id, 0)
  if (!events.some((e) => e.type === 'task.budget_review_required')) {
    await tx.insertEvent(
      task,
      task.id,
      'task.budget_review_required',
      { reason: 'usage_detail_unconfirmed' },
      now,
    )
  }
}

export async function claimCanvasDerive(
  tx: TaskTx,
  task: TaskRecord,
  data: Row,
  now: Date,
  usage?: Usage,
): Promise<TaskRecord | null> {
  if (task.operation !== 'canvas.derive' || task.workbench !== 'ic' || !task.leaseOwner || !task.leaseToken)
    return null
  checkPatch(task, data)
  const updated = await tx.claimTask(task.id, task.version, data, now, {
    owner: task.leaseOwner,
    token: task.leaseToken,
    extraWhere: {
      ...taskScopeWhere(task),
      operation: task.operation,
      taskKind: 'canvas_derive',
      status: task.status,
      executionId: task.executionId,
      usageId: task.usageId,
      submissionUnknown: task.submissionUnknown,
      createdByUserId: task.createdByUserId,
      requestDigest: task.requestDigest,
      sourceAssetId: task.sourceAssetId,
      sourceVersionId: task.sourceVersionId,
      sourceSha256: task.sourceSha256,
      sourceByteSize: BigInt(task.sourceByteSize),
      sourceObjectVersion: task.sourceObjectVersion,
    },
  })
  if (!updated) return null
  if (isTerminalTaskStatus(updated.status)) {
    if (updated.submissionUnknown) invalid()
    await account(tx, updated, now, usage)
  } else if (usage) invalid()
  return updated
}
