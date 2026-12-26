import { BudgetedCallService } from '../../src/budgeted-call.service.ts'
import type { BudgetedCallHandle } from '../../src/budgeted-call-types.ts'
import type { SettleBudgetResult } from '../../src/budget-records.ts'
import type { ModelInvocationStream, ModelInvocationStreamEvent } from '../../src/mp-005-stream.ts'
import type { ModelInvocationView } from '../../src/mp-005-views.ts'
import type { TaskDatabaseService } from '../../src/task-database.service.ts'
import type { UnifiedUsageDetail } from '../../src/unified-usage.ts'

type ReviewCall = {
  readonly taskId: string
  readonly reason: string
  readonly executionId: string | null
  readonly usageId: string | null
}
type ReleaseCall = { readonly taskId: string; readonly reason: string }
type SettleCall = { readonly taskId: string; readonly measured: Record<string, number> }
type BindCall = { readonly usageId: string | null; readonly executionId: string | null }

export type FakeState = {
  readonly reservations: Array<Record<string, unknown>>
  readonly reviews: ReviewCall[]
  readonly releases: ReleaseCall[]
  readonly settles: SettleCall[]
  readonly binds: BindCall[]
  failReview: boolean
  reviewAttempts: number
  settleResult: SettleBudgetResult
}

function defaultReservations(): Array<Record<string, unknown>> {
  return [
    {
      id: 'brsv_1',
      taskId: 'bcall_test',
      status: 'reserved',
      usageId: null,
      executionId: null,
      estimatedAmount: 100,
      unit: 'provider_fee_micros',
    },
  ]
}

function initialState(overrides: Partial<FakeState>): FakeState {
  return {
    reservations: defaultReservations(),
    reviews: [],
    releases: [],
    settles: [],
    binds: [],
    failReview: false,
    reviewAttempts: 0,
    settleResult: { kind: 'settled', reservations: [] },
    ...overrides,
  }
}

function createFakeStore(state: FakeState) {
  return {
    async reserveCallBudget() {
      return state.reservations
    },
    async listScopedReservations() {
      return state.reservations
    },
    async listReservationsByReference() {
      return state.reservations
    },
    async bindReservationReferences(_taskId: string, _scope: unknown, input: BindCall) {
      state.binds.push({ usageId: input.usageId, executionId: input.executionId })
      return state.reservations
    },
    async markBudgetReview(
      taskId: string,
      _scope: unknown,
      reason: string,
      input: { executionId: string | null; usageId: string | null },
    ) {
      state.reviewAttempts += 1
      if (state.failReview) throw new Error('review db down')
      state.reviews.push({
        taskId,
        reason,
        executionId: input.executionId,
        usageId: input.usageId,
      })
    },
    async releaseTaskBudgetInScope(taskId: string, _scope: unknown, reason: string) {
      state.releases.push({ taskId, reason })
      return state.reservations
    },
    async settleTaskBudget(taskId: string, input: { measured: Record<string, number> }) {
      state.settles.push({ taskId, measured: input.measured })
      return state.settleResult
    },
  }
}

export function fakeStore(overrides: Partial<FakeState> = {}) {
  const state = initialState(overrides)
  const store = createFakeStore(state)
  const database = { store: async () => store } as unknown as TaskDatabaseService
  return { service: new BudgetedCallService(database), state }
}

export const scope = {
  workspaceId: 'ws_test',
  ownerNamespace: 'ns_test',
  workbench: 'ic' as const,
  projectId: 'prj_test',
}

export const handle: BudgetedCallHandle = {
  taskId: 'bcall_test',
  scope,
  userId: 'usr_test',
  active: true,
  reservations: [],
}

export const context = {
  caller: { ownerNamespace: 'ns_test', actorId: 'usr_test' },
  scope,
  userId: 'usr_test',
}

export async function captureErrors(fn: () => Promise<void>): Promise<string[]> {
  const originalError = console.error
  const originalWarn = console.warn
  const logs: string[] = []
  const capture = (...args: unknown[]) => {
    logs.push(args.map((entry) => String(entry)).join(' '))
  }
  console.error = capture
  console.warn = capture
  try {
    await fn()
  } finally {
    console.error = originalError
    console.warn = originalWarn
  }
  return logs
}

export function invocationOf(status: string, usageId: string | null): ModelInvocationView {
  return {
    invocationId: 'inv_test',
    status,
    usageId,
    providerRequestId: 'exec_test',
  } as unknown as ModelInvocationView
}

export function streamOf(events: readonly ModelInvocationStreamEvent[]): ModelInvocationStream {
  return {
    events: (async function* () {
      for (const event of events) yield event
    })(),
    abort() {},
  }
}

export const settledDetail: UnifiedUsageDetail = {
  usageId: 'usage_test',
  subjectKind: 'model_invocation',
  subjectId: 'inv_test',
  executionId: 'exec_test',
  assetVersionId: null,
  state: 'settled',
  quantity: 1,
  totals: [
    { unit: 'provider_fee_micros', measured: 120, estimated: null, unknownCount: 0 },
    { unit: 'compute_ms', measured: 17, estimated: null, unknownCount: 0 },
  ],
  receipts: [],
}
