import { refreshable, closedReservations } from './model-meter-receipt.js'
import { markReview, bindReference } from './budget-reference-binding.js'
import { recordText, recoverText } from './text-meter.js'
import { managedText } from './text-model-policy.js'
import { takeApprovedVideo, verifyVideoRequest } from './video-order-confirmation.js'
import { reconcileVideo } from './video-order-reconcile.js'
import { settlementBasis } from './budget-model-cost.js'
import type { ModelBinding } from './budget-reservation-refs.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import {
  prepareSpeechSettlement,
  speechProgressFunded,
  type SpeechResult,
  speechReplay,
  type SpeechObservation,
} from './budgeted-call-speech.js'
import { AccessError } from './access-policy.js'
import type { BudgetReservationRecord, SettleBudgetResult } from './budget-records.js'
import type { ModelInvocationView } from './mp-005-views.js'
import type { ModelInvocationStream } from './mp-005-stream.js'
import type {
  BudgetedCallHandle,
  BudgetedCallInput,
  BudgetedCallScope,
  BudgetedReconcileOutcome,
  UsageDetailReader,
  UsageReference,
} from './budgeted-call-types.ts'
import {
  errorCode,
  isDefiniteRejection,
  mapBudgetError,
  terminalReviewReason,
} from './budgeted-call-errors.ts'
import { TaskDatabaseService } from './task-database.service.js'
import {
  callTaskIdOf,
  unverifiedModelRequest,
  reconcileStream,
  modelKeyOf,
  matchesModelReceipt,
  groupByTaskId,
  groupHandle,
  groupReference,
  pendingReplay,
  recoverReceipt,
  preferOutcome,
  referenceQuery,
} from './budgeted-call-reconcile.ts'
import {
  UNIFIED_USAGE_UNITS,
  measuredMapOf,
  unmeasuredUnitOf,
  type UnifiedUsageDetail,
} from './unified-usage.js'
import { TaskError } from './task-policy.js'
import type { TaskStore } from './task-store.js'

export type {
  BudgetedCallHandle,
  BudgetedCallInput,
  BudgetedCallScope,
  BudgetedReconcileOutcome,
  UsageDetailReader,
  UsageReference,
} from './budgeted-call-types.ts'

export function invocationStatusIsTerminal(status: ModelInvocationView['status']): boolean {
  return status !== 'pending' && status !== 'running'
}

@Injectable()
export class BudgetedCallService {
  constructor(@Inject(TaskDatabaseService) private readonly taskDatabase: TaskDatabaseService) {}

  private async store(): Promise<TaskStore> {
    try {
      return await this.taskDatabase.store()
    } catch (error) {
      mapBudgetError(error)
    }
  }

  async videoOrders() {
    return (await this.store()).videoOrders
  }

  async reserve(
    input: BudgetedCallInput,
    beforeNewReservation?: () => Promise<void>,
  ): Promise<BudgetedCallHandle> {
    const store = await this.store()
    const taskId = callTaskIdOf(input)
    const approved = takeApprovedVideo(input, taskId)
    if (approved) return approved
    const attemptId = randomUUID()
    const scope = input.scope
    try {
      const reservations = await store.reserveCallBudget({
        attemptId,
        ...(input.taskKind === 'model_invocation' && { modelKeyDigest: modelKeyOf(input) }),
        scope,
        userId: input.userId,
        taskId,
        request: { taskKind: input.price?.taskKind ?? input.taskKind, operation: input.operation },
        ...(input.price && { expectedRuleId: input.price.pricingRuleId }),
        resolveModel: input.resolveModel,
        ...(beforeNewReservation === undefined ? {} : { beforeNewReservation }),
        now: new Date(),
      })
      return { taskId, attemptId, scope, userId: input.userId, active: reservations.length > 0, reservations }
    } catch (error) {
      mapBudgetError(error)
    }
  }

  async speechProgressFunded(scope: BudgetedCallScope, userId: string, view: SpeechResult) {
    return speechProgressFunded(await this.store(), scope, userId, view)
  }

  async speechReplay(request: Parameters<typeof speechReplay>[1]) {
    return speechReplay(await this.store(), request)
  }

  async bindModelRequest(handle: BudgetedCallHandle, proof: ModelBinding['proof']) {
    if (!handle.active) return
    const store = await this.store()
    if (handle.text) return store.textUsage.begin(handle.text, proof).catch(mapBudgetError)
    if (!handle.attemptId) throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '缺少模型提交尝试')
    if (handle.video) return verifyVideoRequest(handle.video, proof)
    const bound = await store
      .bindModelRequest(handle.taskId, handle.scope, {
        userId: handle.userId,
        attemptId: handle.attemptId,
        proof,
      })
      .catch(mapBudgetError)
    if (!bound) unverifiedModelRequest()
  }

  async pendingModelReplay(input: BudgetedCallInput): Promise<BudgetedCallHandle | null> {
    return pendingReplay(await this.store(), input)
  }

  private async markReview(
    handle: BudgetedCallHandle,
    reason: string,
    reference?: Partial<UsageReference>,
    now = new Date(),
  ) {
    return markReview(await this.store(), handle, reason, reference, now)
  }

  private async bind(handle: BudgetedCallHandle, reference: UsageReference, now: Date) {
    if (reference.usageId === null && reference.executionId === null && !reference.modelInvocationId)
      return true
    return bindReference(await this.store(), handle, reference, now)
  }
  private async applyDetail(
    handle: BudgetedCallHandle,
    detail: UnifiedUsageDetail,
    reference: UsageReference,
    terminal: boolean,
    now: Date,
  ): Promise<BudgetedReconcileOutcome> {
    if (!terminal) {
      if (detail.state !== 'unknown') return { kind: 'bound' }
      return this.reviewWithReason(handle, 'platform_usage_unknown', reference, now)
    }
    if (detail.state === 'released') {
      const store = await this.store()
      await store.releaseTaskBudgetInScope(handle.taskId, handle.scope, 'platform_released', now)
      return { kind: 'released' }
    }
    if (detail.state !== 'settled') {
      return this.reviewWithReason(handle, terminalReviewReason(detail.state), reference, now)
    }
    return this.settleDetail(handle, detail, reference, now)
  }

  private async reviewWithReason(
    handle: BudgetedCallHandle,
    reason: string,
    reference: UsageReference,
    now: Date,
  ): Promise<BudgetedReconcileOutcome> {
    await this.markReview(handle, reason, reference, now)
    return { kind: 'review', reason }
  }

  private async settleDetail(
    handle: BudgetedCallHandle,
    detail: UnifiedUsageDetail,
    reference: UsageReference,
    now: Date,
  ): Promise<BudgetedReconcileOutcome> {
    const measured = measuredMapOf(detail)
    if (measured === null) {
      const unit = unmeasuredUnitOf(detail) ?? 'unknown'
      return this.reviewWithReason(handle, `measured_usage_missing:${unit}`, reference, now)
    }
    const store = await this.store()
    const executionId = detail.executionId ?? reference.executionId ?? ''
    const usageId = detail.usageId
    const result: SettleBudgetResult = await store.settleTaskBudget(handle.taskId, {
      executionId,
      usageId,
      measured,
      now,
      scope: handle.scope,
    })
    if (result.kind === 'settled' || result.kind === 'already_settled') return { kind: 'settled' }
    if (result.kind === 'skipped') return { kind: 'noop' }
    await this.markReview(handle, result.reason, { usageId, executionId }, now)
    return { kind: 'review', reason: result.reason }
  }

  private async finishWithoutUsage(
    handle: BudgetedCallHandle,
    reference: UsageReference,
    terminal: boolean,
    now: Date,
  ): Promise<BudgetedReconcileOutcome> {
    if (!terminal) return { kind: 'bound' }
    await this.markReview(handle, 'usage_reference_missing', reference, now)
    return { kind: 'review', reason: 'usage_reference_missing' }
  }

  async finish(
    handle: BudgetedCallHandle,
    reference: UsageReference,
    readDetail: UsageDetailReader | undefined,
    terminal: boolean,
  ): Promise<BudgetedReconcileOutcome> {
    if (!handle.active) return { kind: 'no_budget' }
    const now = new Date()
    if (handle.video) return { kind: 'review', reason: 'video_receipt_required' }
    if (!(await this.bind(handle, reference, now))) {
      return { kind: 'review', reason: 'usage_reference_mismatch' }
    }
    const store = await this.store()
    const reservations = await store.listScopedReservations(handle.taskId, handle.scope)
    const closed = closedReservations(reservations)
    if (closed && !refreshable(reservations)) {
      return { kind: 'noop' }
    }
    const { usageId } = groupReference(reference, reservations)
    if (usageId === null) return this.finishWithoutUsage(handle, reference, terminal, now)
    if (!terminal) return { kind: 'bound' }
    const bound = { ...reference, usageId }
    const basis = await settlementBasis(bound, reservations, readDetail, store.observeMeter)
    if (closed) return { kind: 'noop' }
    if (typeof basis === 'string') return this.reviewWithReason(handle, basis, bound, now)
    return this.applyDetail(handle, basis, bound, terminal, now)
  }

  private async reconcileGroups(
    reservations: readonly BudgetReservationRecord[],
    input: {
      readonly reference: UsageReference
      readonly terminal: boolean
      readonly readDetail: UsageDetailReader | undefined
    },
  ): Promise<BudgetedReconcileOutcome> {
    let outcome: BudgetedReconcileOutcome = { kind: 'noop' }
    for (const [taskId, group] of groupByTaskId(reservations)) {
      const handle = groupHandle(taskId, group)
      const reference = groupReference(input.reference, group)
      const result = await this.finish(handle, reference, input.readDetail, input.terminal)
      outcome = preferOutcome(outcome, result)
    }
    return outcome
  }

  async reconcileSpeech(input: SpeechObservation) {
    const prepared = await prepareSpeechSettlement(await this.store(), input)
    if (!prepared) return
    const { handle, reference, readDetail, terminal } = prepared
    await this.finish(handle, reference, readDetail, terminal)
  }

  async reconcileByReference(input: {
    readonly userId: string
    readonly invocation: ModelInvocationView
    readonly scope: BudgetedCallScope
    readonly reference: UsageReference
    readonly terminal: boolean
    readonly readDetail: UsageDetailReader | undefined
  }): Promise<BudgetedReconcileOutcome> {
    const store = await this.store()
    if (managedText(input.invocation.purpose)) {
      const id = await store.textUsage.find(input, { invocationId: input.invocation.invocationId })
      if (id) return recordText(store, id, input, input.invocation, input.readDetail)
    }
    const video = await store.videoOrders?.byInvocation(input, input.invocation.invocationId)
    if (video) return reconcileVideo(store, video.video, input.invocation, input.readDetail)
    const reference = referenceQuery(input.reference)
    if (reference === null) return { kind: 'noop' }
    const reservations = await store.listReservationsByReference(reference, input.scope)
    const rows = reservations.filter(
      (row) =>
        row.userId === input.userId &&
        row.metadata?.modelInvocationId === input.invocation.invocationId &&
        matchesModelReceipt(row, input.invocation),
    )
    if (!rows.length || rows.some((row) => row.taskId !== rows[0]?.taskId)) return { kind: 'noop' }
    return this.reconcileGroups(rows, input)
  }

  async handleError(handle: BudgetedCallHandle, error: unknown): Promise<BudgetedReconcileOutcome> {
    if (!handle.active) return { kind: 'no_budget' }
    const now = new Date()
    if (handle.text) {
      await (await this.store()).textUsage.fail(handle.taskId, isDefiniteRejection(error))
      return { kind: 'noop' }
    }
    if (handle.video) {
      const reject = isDefiniteRejection(error)
      const reason = reject
        ? 'platform_rejected:' + errorCode(error).toUpperCase()
        : 'call_outcome_unknown:' + errorCode(error)
      const released = await (
        await this.videoOrders()
      ).failure(handle.video, handle.attemptId, reason, reject)
      return released ? { kind: 'released' } : { kind: 'review', reason }
    }
    if (isDefiniteRejection(error)) {
      const store = await this.store()
      const code = error instanceof AccessError ? error.code : 'UNKNOWN'
      const released = await store.releaseTaskBudgetInScope(
        handle.taskId,
        handle.scope,
        `platform_rejected:${code}`,
        now,
        handle.attemptId,
      )
      return handle.reservations.length && !released.length ? { kind: 'noop' } : { kind: 'released' }
    }
    const reason = `call_outcome_unknown:${errorCode(error)}`
    await this.markReview(handle, reason, undefined, now)
    return { kind: 'review', reason }
  }

  // 只找发起人的原预留。恢复时不为当前查单人另建预留，也不覆盖已关联的用量。
  async recoverModelInvocation(
    call: Parameters<typeof recoverReceipt>[1],
    lookup: () => Promise<ModelInvocationView>,
    readDetail: UsageDetailReader,
  ): Promise<ModelInvocationView | null> {
    const store = await this.store()
    if (managedText(call.operation)) {
      const receipt = await recoverText(store, call, lookup, readDetail)
      if (receipt) return receipt
    }
    return recoverReceipt(store, call, lookup, async (handle, invocation) =>
      this.wrapInvocationResponse({ handle, invocation, readDetail }),
    )
  }

  async wrapInvocationResponse(input: {
    readonly handle: BudgetedCallHandle
    readonly invocation: ModelInvocationView
    readonly readDetail: UsageDetailReader | undefined
  }): Promise<BudgetedReconcileOutcome> {
    if (input.handle.text)
      return recordText(
        await this.store(),
        input.handle.taskId,
        input.handle,
        input.invocation,
        input.readDetail,
      )
    if (input.handle.video)
      return reconcileVideo(await this.store(), input.handle.video, input.invocation, input.readDetail)
    // 档案可能在查目录和受理之间重新发布。不能把另一模型的回执绑定到原预留。
    if (input.handle.reservations.some((r) => r.model !== input.invocation.modelId)) {
      return this.reviewWithReason(
        input.handle,
        'model_mismatch',
        { usageId: null, executionId: null },
        new Date(),
      )
    }
    return this.finish(
      input.handle,
      {
        modelInvocationId: input.invocation.invocationId,
        ...(input.handle.reservations.some((row) => row.metadata?.meterOnly) && {
          modelReceipt: {
            provider: input.invocation.provider,
            configVersion: input.invocation.configVersion,
            calledAt: input.invocation.createdAt,
            usage: input.invocation.usage,
          },
        }),
        usageId: input.invocation.usageId,
        executionId: input.invocation.providerRequestId,
      },
      input.readDetail,
      invocationStatusIsTerminal(input.invocation.status),
    )
  }

  wrapStream(input: {
    readonly handle: BudgetedCallHandle
    readonly stream: ModelInvocationStream
    readonly readDetail: UsageDetailReader | undefined
  }): ModelInvocationStream {
    const { handle, stream, readDetail } = input
    const settleError = async (reason: string): Promise<void> => {
      if (!handle.active) return
      if (handle.text) return (await this.store()).textUsage.fail(handle.taskId, false)
      await this.markReview(handle, reason)
    }
    const reconcileCompleted = (invocation: ModelInvocationView) =>
      this.wrapInvocationResponse({ handle, invocation, readDetail })
    return reconcileStream(stream, reconcileCompleted, settleError)
  }

  settledUnitsSupported(): readonly string[] {
    return UNIFIED_USAGE_UNITS
  }
}
