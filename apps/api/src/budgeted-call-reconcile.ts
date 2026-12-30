import type { ModelInvocationStream } from './mp-005-stream.js'
import { errorCode } from './budgeted-call-errors.js'
import { AccessError, accessFail } from './access-policy.js'
import type { TaskStore } from './task-store.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { sha256Hex } from './mp-003-contract.js'
import type {
  BudgetedCallInput,
  BudgetedCallHandle,
  BudgetedReconcileOutcome,
  UsageReference,
} from './budgeted-call-types.ts'
import type { BudgetReservationRecord } from './budget-records.js'

export function modelKeyOf(input: Pick<BudgetedCallInput, 'scope' | 'idempotencyKey'>) {
  return sha256Hex(JSON.stringify([input.scope.ownerNamespace, input.idempotencyKey]))
}

export function callTaskIdOf(input: Omit<BudgetedCallInput, 'resolveModel'>): string {
  const digest = sha256Hex(
    JSON.stringify([
      input.scope.workspaceId,
      input.scope.ownerNamespace,
      input.scope.workbench,
      input.scope.projectId,
      input.userId,
      input.taskKind,
      input.operation,
      input.idempotencyKey,
    ]),
  )
  return `bcall_${digest.slice(0, 40)}`
}

export function referenceQuery(reference: UsageReference): { usageId?: string; executionId?: string } | null {
  if (reference.usageId === null && reference.executionId === null) return null
  return {
    ...(reference.usageId === null ? {} : { usageId: reference.usageId }),
    ...(reference.executionId === null ? {} : { executionId: reference.executionId }),
  }
}

export function groupHandle(taskId: string, group: readonly BudgetReservationRecord[]): BudgetedCallHandle {
  const first = group[0]!
  return {
    taskId,
    scope: {
      workspaceId: first.workspaceId,
      ownerNamespace: first.ownerNamespace,
      workbench: first.workbench,
      projectId: first.projectId,
    },
    userId: first.userId,
    active: true,
    reservations: group,
  }
}

export function groupReference(
  reference: UsageReference,
  group: readonly BudgetReservationRecord[],
): UsageReference {
  return {
    usageId: reference.usageId ?? group.find((entry) => entry.usageId !== null)?.usageId ?? null,
    executionId:
      reference.executionId ?? group.find((entry) => entry.executionId !== null)?.executionId ?? null,
  }
}

export function preferOutcome(
  current: BudgetedReconcileOutcome,
  next: BudgetedReconcileOutcome,
): BudgetedReconcileOutcome {
  return next.kind === 'noop' || next.kind === 'no_budget' ? current : next
}

export function groupByTaskId(
  reservations: readonly BudgetReservationRecord[],
): Map<string, BudgetReservationRecord[]> {
  const grouped = new Map<string, BudgetReservationRecord[]>()
  for (const reservation of reservations) {
    const list = grouped.get(reservation.taskId)
    if (list) list.push(reservation)
    else grouped.set(reservation.taskId, [reservation])
  }
  return grouped
}

function hasModelReceipt(row: BudgetReservationRecord) {
  return Boolean(row.metadata?.modelInvocationId || row.usageId || row.executionId)
}

function hasBoundRequest(row: BudgetReservationRecord) {
  const metadata = row.metadata
  return (
    typeof metadata?.modelRequestDigest === 'string' &&
    typeof metadata.modelProfileKey === 'string' &&
    typeof metadata.modelInputDigest === 'string'
  )
}

async function requireModelProof(
  store: TaskStore,
  rows: readonly BudgetReservationRecord[],
  taskId: string,
  scope: BudgetedCallInput['scope'],
) {
  if (!rows.some((row) => row.status === 'reserved' && !hasModelReceipt(row) && !hasBoundRequest(row))) return
  await store.markBudgetReview(taskId, scope, 'model_request_unverified', {
    executionId: null,
    usageId: null,
    now: new Date(),
  })
  unverifiedModelRequest()
}

export function unverifiedModelRequest(): never {
  accessFail(
    'LEDGER_IDEMPOTENCY_CONFLICT',
    '原始模型请求无法核实，预算待核对',
    409,
    'model_request_unverified',
  )
}

function matchesBoundInput(row: BudgetReservationRecord, invocation: ModelInvocationView) {
  return (
    !hasBoundRequest(row) ||
    (row.metadata?.modelProfileKey === invocation.profileKey &&
      row.metadata.modelInputDigest === invocation.inputDigest)
  )
}

export function matchesModelReceipt(row: BudgetReservationRecord, invocation: ModelInvocationView) {
  const id = row.metadata?.modelInvocationId
  return (
    row.model === invocation.modelId &&
    matchesBoundInput(row, invocation) &&
    (id === undefined || id === invocation.invocationId) &&
    (row.usageId === null || row.usageId === invocation.usageId) &&
    (row.executionId === null || row.executionId === invocation.providerRequestId)
  )
}

export async function pendingReplay(store: TaskStore, input: BudgetedCallInput) {
  const taskId = callTaskIdOf(input)
  if (await store.videoOrders?.byKey(input, modelKeyOf(input), taskId)) unverifiedModelRequest()
  const rows = await store.listScopedReservations(taskId, input.scope)
  await requireModelProof(store, rows, taskId, input.scope)
  if (
    !rows.length ||
    rows.some(
      (r) =>
        r.status !== 'reserved' ||
        r.userId !== input.userId ||
        // 历史引用可用于对账，但规范化后的参数无法证明原请求是否省略了默认值。
        (typeof r.metadata?.modelInvocationId !== 'string' && !hasBoundRequest(r)) ||
        typeof r.metadata?.modelRequestDigest !== 'string' ||
        (input.price && r.pricingRuleId !== input.price.pricingRuleId),
    )
  )
    return null
  return groupHandle(taskId, rows)
}

export function unreceiptedModelRequest(row: BudgetReservationRecord) {
  return row.status === 'reserved' && !hasModelReceipt(row) && hasBoundRequest(row)
}

export function missingInvocation(error: unknown) {
  return error instanceof AccessError && error.status === 404 && error.code === 'MODEL_INVOCATION_NOT_FOUND'
}

export async function recoverReceipt(
  store: TaskStore,
  call: Omit<BudgetedCallInput, 'taskKind' | 'resolveModel'> & {
    requireOriginal?: (rows: readonly BudgetReservationRecord[]) => void
  },
  lookup: () => Promise<ModelInvocationView>,
  reconcile: (
    handle: BudgetedCallHandle,
    invocation: ModelInvocationView,
  ) => Promise<BudgetedReconcileOutcome>,
) {
  const taskId = callTaskIdOf({ ...call, taskKind: 'model_invocation' })
  const video = await store.videoOrders?.byKey(call, modelKeyOf(call), taskId)
  if (video) {
    call.requireOriginal?.(video.reservations)
    const receipt = await lookup()
    await reconcile(video, receipt)
    return receipt
  }
  const reservations = await recoveryRows(store, taskId, call)
  let invocation: ModelInvocationView
  try {
    invocation = await lookup()
  } catch (error) {
    if (!missingInvocation(error)) throw error
    // 查无只说明尚未取号，是否可补交由业务状态决定。已有受理凭据时不能退回未取号。
    if (
      reservations.some(
        (r) =>
          !unreceiptedModelRequest(r) ||
          r.userId !== call.userId ||
          r.metadata?.modelKeyDigest !== modelKeyOf(call) ||
          (call.price && r.pricingRuleId !== call.price.pricingRuleId),
      )
    )
      throw error
    return null
  }
  if (
    invocation.purpose !== call.operation ||
    reservations.some(
      (r) =>
        r.userId !== call.userId ||
        !matchesModelReceipt(r, invocation) ||
        (call.price && r.pricingRuleId !== call.price.pricingRuleId),
    )
  ) {
    accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '原调用与预留不一致', 409, 'invocation_mismatch')
  }
  if (
    reservations.some((r) => r.status === 'reserved' || (r.status === 'settled' && r.metadata?.meterOnly))
  ) {
    await reconcile(groupHandle(taskId, reservations), invocation)
  }
  return invocation
}

export function reconcileStream(
  stream: ModelInvocationStream,
  reconcileCompleted: (invocation: ModelInvocationView) => Promise<BudgetedReconcileOutcome>,
  settleError: (reason: string) => Promise<void>,
): ModelInvocationStream {
  let settled = false
  const events = (async function* () {
    try {
      for await (const event of stream.events) {
        if (event.type === 'completed') {
          settled = true
          await reconcileCompleted(event.invocation)
          yield event
          continue
        }
        if (event.type === 'error') {
          settled = true
          await settleError(`stream_error:${event.code.toLowerCase()}`)
          yield event
          continue
        }
        yield event
      }
      if (!settled) {
        settled = true
        await settleError('stream_interrupted')
      }
    } catch (error) {
      if (!settled) {
        settled = true
        await settleError(`stream_interrupted:${errorCode(error)}`)
      }
      throw error
    } finally {
      if (!settled) {
        settled = true
        await settleError('stream_interrupted')
      }
    }
  })()
  return {
    events,
    abort: () => stream.abort(),
  }
}

async function recoveryRows(store: TaskStore, taskId: string, call: Parameters<typeof recoverReceipt>[1]) {
  const reservations = await store.listScopedReservations(taskId, call.scope)
  call.requireOriginal?.(reservations)
  if (
    !reservations.length &&
    (await store.otherModelOwner(call.scope.ownerNamespace, modelKeyOf(call), taskId))
  ) {
    accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '原键已绑定其他调用', 409, 'invocation_mismatch')
  }
  await requireModelProof(store, reservations, taskId, call.scope)
  return reservations
}
