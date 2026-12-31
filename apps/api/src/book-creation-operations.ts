import { activeCreations } from './book-creation-stop.js'
import { cc0PreviewEnabled } from './book-creation-cc0.ts'
import { confirmedVersion } from './cy-task-removal.js'
import { batchKeyOf, isBatchLocked, batchRunning } from './book-creation-batch-sync.js'
import { creationCatalogStyles } from './book-creation-catalog.ts'
import type { AccessResult } from './access-policy.js'
import type { CreationContext } from './book-creation-planner.js'
import { billingRecord, freeSelectionFor, planForRequest, prepareFreeRun } from './book-creation-planner.js'
import {
  catalogMaxStyles,
  catalogModes,
  catalogSources,
  creationRunView,
  freeModelSnapshot,
  planView,
  type FreeModelView,
} from './book-creation-support.js'
import { executeNonFreeCreation } from './book-creation-execute.js'
import { confirmFreeCreation } from './book-creation-free-execute.js'
import { BookError } from './books/errors.js'
import {
  assertCreationPairTargets,
  parseCreationConfirmBody,
  parseCreationPairBody,
} from './books/creation-api.js'
import { pairBatchFiles } from './books/batch-pairing.js'
import { syncConfirmedFreeBatch, syncFailedFreeBatch } from './book-creation-batch-sync.js'
import { normalizeCreationRequest } from './books/creation-request.js'
import type { CreationRunRecord } from './books/creation-types.js'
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
    const capabilities = await runtime.platform.listFreeCapabilities(scope)
    const sorted = capabilities.slice().sort((left, right) => left.profileKey.localeCompare(right.profileKey))
    const freeModels: Record<string, unknown>[] = []
    for (const capability of sorted) {
      const snapshot: FreeModelView = freeModelSnapshot(capability)
      const billing = await runtime.platform.freeBilling(scope, snapshot.modelId)
      if (snapshot.available && billing.status === 'blocked') {
        snapshot.available = false
        snapshot.unavailableReason = billing.description
      }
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
    const { styles, effectCount } = await creationCatalogStyles(runtime, scope)
    const soundStatus = await runtime.bundles.soundCatalogStatus()
    return {
      status: 200,
      body: {
        status: 'ok',
        creation: {
          bookId,
          modes: catalogModes(),
          cc0Preview: cc0PreviewEnabled(),
          soundCatalog: { ...soundStatus, canRefresh: scope.canWrite && soundStatus.canRefresh },
          styles,
          effectCount,
          layoutCount: new Set(styles.map((style) => style.layoutName)).size,
          maxStyles: catalogMaxStyles(),
          sources,
          unavailableSources,
          freeModels: models.freeModels,
          defaultFreeProfileKey: models.defaultFreeProfileKey,
          ...(models.freeModelsError === undefined ? {} : { freeModelsError: models.freeModelsError }),
          latestBatchId: await store.latestBatchId(bookScopeOf(scope), bookId),
          activeRuns: activeCreations(scope, bookId),
          runs: runs.map(creationRunView),
        },
      },
    }
  })
}

export async function creationSoundCatalogRefreshOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_sound_catalog_refresh', true, async (scope) => {
    runtime.requireBookId(bookId)
    const store = await runtime.database.store()
    await runtime.loaded(store, scope, bookId)
    const soundCatalog = await runtime.bundles.refreshSoundCatalog()
    runtime.audit(scope, 'book_creation_sound_catalog_refresh', bookId, {
      state: soundCatalog.state,
      mode: soundCatalog.mode,
      itemCount: soundCatalog.itemCount,
    })
    return {
      status: 200,
      body: { status: 'ok', soundCatalog },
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

export function creationRemoveOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  runId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_remove', true, async (scope) => {
    runtime.requireBookId(bookId)
    const version = confirmedVersion(body)
    if (version === null) throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
    const store = await runtime.database.store()
    const key = bookScopeOf(scope)
    const run = await store.findRun(key, bookId, runId)
    if (!run) throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
    if (run.batchId && isBatchLocked(batchKeyOf(scope, bookId, run.batchId))) throw batchRunning()
    await store.removeRun({ scope: key, bookId, id: runId, userId: scope.userId, version })
    runtime.audit(scope, 'book_creation_remove', bookId, { runId, version })
    return { status: 200, body: { status: 'ok' } }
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
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const run = await store.findRun(bookScopeOf(scope), bookId, runId)
    if (run === null) throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
    const parsed = parseCreationConfirmBody(body)
    const ctx: CreationContext = { runtime, store, scope, loaded, bookId }
    try {
      const confirmed = await confirmFreeCreation(ctx, run, parsed)
      try {
        await syncConfirmedFreeBatch({ ctx, run, confirmed })
      } catch {
        // 批次同步失败不覆盖已完成的自由创作。
      }
      return creationResponse(runtime, scope, confirmed.loaded, confirmed.run)
    } catch (error) {
      try {
        await syncFailedFreeBatch({ ctx, run })
      } catch {
        // 失败状态同步失败时保留原始错误。
      }
      throw error
    }
  })
}

export async function creationBatchPairOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch_pair', false, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = parseCreationPairBody(body)
    const store = await runtime.database.store()
    const detail = await store.detail(bookScopeOf(scope), bookId)
    if (!detail) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    const pairing = pairBatchFiles(parsed)
    assertCreationPairTargets(parsed, pairing)
    runtime.audit(scope, 'book_creation_batch_pair', bookId, {
      accepted: pairing.counts.accepted,
      rejected: pairing.counts.rejected,
      scriptsPaired: pairing.counts.scriptsPaired,
      insertsPaired: pairing.counts.insertsPaired,
    })
    return { status: 200, body: { status: 'ok', bookId, pairing } }
  })
}
