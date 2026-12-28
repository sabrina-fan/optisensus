import assert from 'node:assert/strict'
import type { BookWriteScope } from '../../src/book-creation-batch-store.ts'
import { BookError } from '../../src/books/errors.ts'
import {
  emptySummary,
  type BatchItemRecord,
  type CreationBatchRecord,
} from '../../src/books/creation-batch-types.ts'
import type { CreationRunRecord } from '../../src/books/creation-types.ts'

export const scope = {
  workspaceId: 'ws',
  ownerNamespace: 'ns',
  userId: 'user',
  role: 'admin' as const,
  canWrite: true,
  workbench: 'cy' as const,
}

export function planOf(styleId: string, mode = 'pick') {
  return {
    mode,
    styleId,
    styleName: styleId,
    layout: 1 as const,
    layoutName: '版式',
    reason: '沿用原方案',
    seed: 'seed',
    request: {},
  }
}

export function itemOf(
  patch: Partial<BatchItemRecord> & Pick<BatchItemRecord, 'index' | 'draftId' | 'status'>,
): BatchItemRecord {
  return {
    mode: 'pick',
    runId: null,
    styleId: null,
    layoutOption: null,
    exportId: null,
    plan: planOf('STY-KEEP'),
    request: { mode: 'pick', styleIds: ['STY-KEEP'] },
    errorCode: null,
    errorMessage: null,
    stage: null,
    attempts: 1,
    enroll: null,
    startedAt: '2026-12-26T00:00:00.000Z',
    finishedAt: null,
    ...patch,
  }
}

export function runOf(
  patch: Partial<CreationRunRecord> & Pick<CreationRunRecord, 'id' | 'status'>,
): CreationRunRecord {
  const now = new Date('2026-12-26T00:00:00.000Z')
  return {
    bookId: '0123456789abcdef',
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    draftId: 'draft-1',
    kind: 'batch',
    mode: 'pick',
    batchId: 'cy015-retry',
    batchIndex: 1,
    request: {},
    plan: planOf('STY-KEEP'),
    model: null,
    billing: null,
    confirmation: null,
    render: null,
    styleId: 'STY-KEEP',
    layoutOption: 1,
    sourceExportId: null,
    draftExportId: null,
    errorCode: patch.status === 'failed' ? 'BOOK_CREATION_RENDER_FAILED' : null,
    createdByUserId: scope.userId,
    createdAt: now,
    updatedAt: now,
    version: 1,
    ...patch,
  }
}

export function exportOf(id: string, runId: string, styleId: string) {
  return {
    id,
    creation: { runId, styleId, layout: 1 as const },
  }
}

export type World = {
  batch: CreationBatchRecord
  runs: Map<string, CreationRunRecord>
  exports: { id: string; creation?: { runId?: string; styleId?: string; layout?: 0 | 1 | 2 } }[]
  productionStarts: number
  runtime: Record<string, unknown>
  store: Record<string, unknown>
}

export function worldOf(input: {
  batchId: string
  items: BatchItemRecord[]
  runs?: CreationRunRecord[]
  exports?: World['exports']
  onCreateRun?: (run: CreationRunRecord) => void
}): World {
  const now = new Date('2026-12-26T00:00:00.000Z')
  const state: World = {
    batch: {
      id: input.batchId,
      bookId: '0123456789abcdef',
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'cy',
      status: 'partial',
      enroll: false,
      requestDigest: 'digest',
      items: input.items,
      summary: emptySummary(input.items.length, now.toISOString()),
      createdByUserId: scope.userId,
      createdAt: now,
      updatedAt: now,
      version: 1,
    },
    runs: new Map((input.runs ?? []).map((run) => [run.id, run])),
    exports: input.exports ?? [],
    productionStarts: 0,
    runtime: {},
    store: {},
  }
  state.store = storeOf(state, input.onCreateRun)
  state.runtime = runtimeOf(state)
  return state
}

function requireOwner(state: World, scope: BookWriteScope) {
  const fence = scope.batchFence
  if (!fence) return
  const lease = state.batch.summary.lease
  if (state.batch.id !== fence.batchId || lease?.token !== fence.token || lease.expiresAt <= Date.now()) {
    throw new BookError('BOOK_CREATION_BATCH_RUNNING', '执行权已失效')
  }
}

function storeOf(state: World, onCreateRun?: (run: CreationRunRecord) => void) {
  return {
    findBatch: async () => structuredClone(state.batch),
    updateBatch: async (
      scope: BookWriteScope,
      _bookId: string,
      _batchId: string,
      version: number,
      patch: Partial<CreationBatchRecord>,
    ) => {
      requireOwner(state, scope)
      if (state.batch.version !== version) throw new Error('批次版本冲突')
      if (patch.items !== undefined) state.batch.items = patch.items
      if (patch.summary !== undefined) state.batch.summary = patch.summary
      if (patch.status !== undefined) state.batch.status = patch.status
      state.batch.version += 1
      state.batch.updatedAt = new Date()
      return state.batch
    },
    findRun: async (_scope: unknown, _bookId: string, runId: string) => state.runs.get(runId) ?? null,
    updateRun: async (
      scope: BookWriteScope,
      _book: string,
      id: string,
      version: number,
      patch: Partial<CreationRunRecord>,
    ) => {
      requireOwner(state, scope)
      const run = state.runs.get(id)!
      assert.equal(run.version, version)
      const updated = { ...run, ...patch, version: version + 1 }
      state.runs.set(id, updated)
      return updated
    },
    removedRunIds: async () => new Set<string>(),
    listRuns: async () => [...state.runs.values()],
    createRun: async (scope: BookWriteScope, run: CreationRunRecord) => {
      requireOwner(state, scope)
      const stored = { ...run, createdAt: new Date(), updatedAt: new Date(), version: 1 }
      state.runs.set(stored.id, stored)
      onCreateRun?.(stored)
      return stored
    },
  }
}

function runtimeOf(state: World) {
  const loaded = () => ({
    state: { drafts: [{ id: 'draft-1', exports: state.exports }] },
    detail: { book: { id: state.batch.bookId } },
  })
  return {
    requireBookId: () => undefined,
    withScope: async (
      _route: unknown,
      _action: string,
      _writable: boolean,
      operation: (value: typeof scope) => Promise<unknown>,
    ) => operation(scope),
    database: { store: async () => state.store },
    loaded,
    bookView: async () => ({ id: state.batch.bookId }),
    audit: () => undefined,
    draftIndex: () => {
      state.productionStarts += 1
      throw new Error('模拟执行入口故障')
    },
    callerOf: () => ({ id: 'caller' }),
    platform: {
      listFreeCapabilities: async () => [
        {
          profileKey: 'free-local',
          purpose: 'book',
          displayName: '本地模型',
          provider: 'synthetic',
          modelId: 'synthetic-free',
          capabilities: [],
          configVersion: 1,
          parameters: {},
          rateLimit: null,
          available: true,
          unavailableReason: null,
          authorization: { state: 'active', authorized: true, expiresAt: null },
        },
      ],
      freeBilling: async () => ({
        taskKind: 'book_free',
        operation: 'book.free',
        model: 'synthetic-free',
        pricingRuleId: null,
        pricingRuleVersion: null,
        terms: [],
        description: '合成计费',
        digest: 'a'.repeat(64),
      }),
    },
  }
}

export function failedItem(runId: string) {
  return itemOf({
    index: 1,
    draftId: 'draft-1',
    status: 'failed',
    runId,
    errorCode: 'BOOK_CREATION_STATE_INVALID',
  })
}

export function contextOf(state: World) {
  return {
    runtime: state.runtime,
    store: state.store,
    scope,
    bookId: state.batch.bookId,
    loaded: {
      state: { drafts: [{ id: 'draft-1', exports: state.exports }] },
      detail: { book: { id: state.batch.bookId } },
    },
  } as unknown as import('../../src/book-creation-planner.ts').CreationContext
}
