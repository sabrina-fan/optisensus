import type { AccessResult } from './access-policy.js'
import type { CreationContext } from './book-creation-planner.js'
import { billingRecord, freeSelectionFor, planForRequest, prepareFreeRun } from './book-creation-planner.js'
import {
  catalogLayoutCount,
  catalogMaxStyles,
  catalogModes,
  catalogSources,
  catalogStyles,
  creationRunView,
  freeModelSnapshot,
  planView,
  type FreeModelView,
} from './book-creation-support.js'
import { executeNonFreeCreation } from './book-creation-execute.js'
import { confirmFreeCreation } from './book-creation-free-execute.js'
import { BookError } from './books/errors.js'
import { parseCreationBatchBody, parseCreationConfirmBody } from './books/creation-api.js'
import { normalizeCreationRequest } from './books/creation-request.js'
import type { CreationPlan, CreationRunRecord } from './books/creation-types.js'
import { bookScopeOf } from './book-http-support.js'
import type { BookStudioRoute, BookStudioRuntime, LoadedStudio, ServiceScope } from './book-studio-runtime.js'

async function creationResponse(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  loaded: LoadedStudio,
  run: CreationRunRecord,
): Promise<AccessResult> {
  const book = await runtime.bookView(scope, loaded)
  return { status: 200, body: { status: 'ok', book, creation: creationRunView(run) } }
}

async function freeModelsCatalog(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
): Promise<{
  freeModels: Record<string, unknown>[]
  defaultFreeProfileKey: string | null
  freeModelsError?: { code: string; message: string }
}> {
  try {
    const capabilities = await runtime.platform.listFreeCapabilities(runtime.callerOf(scope))
    const sorted = capabilities.slice().sort((left, right) => left.profileKey.localeCompare(right.profileKey))
    const freeModels: Record<string, unknown>[] = []
    for (const capability of sorted) {
      const snapshot: FreeModelView = freeModelSnapshot(capability)
      const billing = await runtime.platform.freeBilling(scope, snapshot.modelId)
      freeModels.push({ ...snapshot, billing: billingRecord(billing) })
    }
    const firstAvailable = freeModels.find((entry) => entry.available === true)
    return {
      freeModels,
      defaultFreeProfileKey:
        typeof firstAvailable?.profileKey === 'string' ? firstAvailable.profileKey : null,
    }
  } catch (error) {
    if (!(error instanceof BookError)) throw error
    return {
      freeModels: [],
      defaultFreeProfileKey: null,
      freeModelsError: { code: error.code, message: error.message },
    }
  }
}

export async function creationCatalogOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_catalog', false, async (scope) => {
    runtime.requireBookId(bookId)
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const runs = await store.listRuns(bookScopeOf(scope), bookId)
    const { sources, unavailableSources } = catalogSources(loaded.state.drafts)
    const models = await freeModelsCatalog(runtime, scope)
    return {
      status: 200,
      body: {
        status: 'ok',
        creation: {
          bookId,
          modes: catalogModes(),
          styles: catalogStyles(),
          layoutCount: catalogLayoutCount(),
          maxStyles: catalogMaxStyles(),
          sources,
          unavailableSources,
          freeModels: models.freeModels,
          defaultFreeProfileKey: models.defaultFreeProfileKey,
          ...(models.freeModelsError === undefined ? {} : { freeModelsError: models.freeModelsError }),
          runs: runs.map(creationRunView),
        },
      },
    }
  })
}

export async function creationPlanOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_plan', false, async (scope) => {
    runtime.requireBookId(bookId)
    const request = normalizeCreationRequest(body)
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const ctx: CreationContext = { runtime, store, scope, loaded, bookId }
    const planned = await planForRequest(ctx, draftId, request)
    let extra: {
      bookId: string
      draftId: string
      model?: FreeModelView
      billing?: Record<string, unknown>
    } = { bookId, draftId: planned.draftId }
    if (request.mode === 'free') {
      const selection = await freeSelectionFor(ctx, request)
      extra = {
        ...extra,
        model: selection.model,
        billing: billingRecord(selection.billing),
      }
    }
    return {
      status: 200,
      body: { status: 'ok', plan: planView(planned.plan, extra) },
    }
  })
}

export async function creationCreateOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_create', true, async (scope) => {
    runtime.requireBookId(bookId)
    const request = normalizeCreationRequest(body)
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const ctx: CreationContext = { runtime, store, scope, loaded, bookId }
    if (request.mode === 'free') {
      const run = await prepareFreeRun(ctx, draftId, request, 'single')
      runtime.audit(scope, 'book_creation_prepare', bookId, { runId: run.id, draftId })
      return creationResponse(runtime, scope, loaded, run)
    }
    const executed = await executeNonFreeCreation(ctx, draftId, request, 'single')
    return creationResponse(runtime, scope, executed.loaded, executed.run)
  })
}

export async function creationConfirmOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  runId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_confirm', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = parseCreationConfirmBody(body)
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const run = await store.findRun(bookScopeOf(scope), bookId, runId)
    if (run === null) throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
    const ctx: CreationContext = { runtime, store, scope, loaded, bookId }
    const confirmed = await confirmFreeCreation(ctx, run, parsed)
    return creationResponse(runtime, scope, confirmed.loaded, confirmed.run)
  })
}

export async function creationBatchOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = parseCreationBatchBody(body)
    const store = await runtime.database.store()
    let current = await runtime.loaded(store, scope, bookId)
    const creations: CreationRunRecord[] = []
    for (const item of parsed.items) {
      const ctx: CreationContext = { runtime, store, scope, loaded: current, bookId }
      if (item.request.mode === 'free') {
        creations.push(await prepareFreeRun(ctx, item.draftId, item.request, 'batch'))
      } else {
        const executed = await executeNonFreeCreation(ctx, item.draftId, item.request, 'batch')
        current = executed.loaded
        creations.push(executed.run)
      }
    }
    runtime.audit(scope, 'book_creation_batch', bookId, {
      batchId: parsed.batchId,
      count: creations.length,
      modes: creations.map((run) => run.mode),
    })
    const book = await runtime.bookView(scope, current)
    return {
      status: 200,
      body: { status: 'ok', book, creations: creations.map(creationRunView) },
    }
  })
}

export type { CreationPlan }
