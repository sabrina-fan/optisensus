import { isDeepStrictEqual } from 'node:util'
import type { BookAssetGateway } from './book-asset-gateway.js'
import type { AccessDatabaseService } from './access-database.service.js'
import type { ReferencePlatformService } from './reference-platform.service.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'
import type { AssetDatabaseService } from './asset-database.service.js'
import type { GalleryDatabaseService } from './gallery-database.service.js'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { BookDatabaseService } from './book-database.service.js'
import { bookFailureByCode, bookScopeOf } from './book-http-support.js'
import type { BookStore } from './book-store.js'
import { BookStudioPlatformService, type BookStudioCaller } from './book-studio-platform.service.js'
import { BookStudioRenderer } from './book-studio-renderer.js'
import { BookStudioViewService } from './book-studio-view.service.js'
import { BookError } from './books/errors.js'
import { isBookId } from './books/policy.js'
import { emptyStudioState, type StudioState } from './books/studio.js'
import { isStudioDraftId, type StudioParseResult } from './books/studio-policy.js'
import type { BookDetailRecord } from './books/types.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type BookStudioRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type BookStudioAudioPayload = {
  query: unknown
  body: unknown
  contentTypeHeader: string | undefined
  fileNameHeader: string | undefined
}

export type ServiceScope = AuthorizedWorkbenchScope & {
  workbench: 'cy'
}

export type LoadedStudio = {
  detail: BookDetailRecord
  version: number
  state: StudioState
}

export class BookStudioRuntime {
  private readonly guard = new AccessGuard()

  readonly workbench: WorkbenchAccessService
  readonly database: BookDatabaseService
  readonly platform: BookStudioPlatformService
  readonly renderer: BookStudioRenderer
  readonly bookAssets: BookAssetGateway
  readonly studioView: BookStudioViewService
  readonly assets: AssetDatabaseService
  readonly bundles: import('./bundle.service.js').BundleService
  readonly library: import('./library-database.service.js').LibraryDatabaseService
  readonly gallery: GalleryDatabaseService
  readonly referenceMedia: ReferencePlatformService
  readonly gateway: PlatformGatewayService
  readonly selections: import('./model-selection.service.js').ModelSelectionService
  readonly access: AccessDatabaseService
  readonly templates: import('./template-database.service.js').TemplateDatabaseService
  constructor(
    services: Pick<
      BookStudioRuntime,
      | 'workbench'
      | 'database'
      | 'platform'
      | 'renderer'
      | 'bookAssets'
      | 'studioView'
      | 'assets'
      | 'library'
      | 'gallery'
      | 'bundles'
      | 'referenceMedia'
      | 'gateway'
      | 'access'
      | 'selections'
      | 'templates'
    >,
  ) {
    this.workbench = services.workbench
    this.database = services.database
    this.platform = services.platform
    this.renderer = services.renderer
    this.bookAssets = services.bookAssets
    this.studioView = services.studioView
    this.assets = services.assets
    this.library = services.library
    this.gallery = services.gallery
    this.bundles = services.bundles
    this.referenceMedia = services.referenceMedia
    this.gateway = services.gateway
    this.selections = services.selections
    this.access = services.access
    this.templates = services.templates
  }

  input<T>(parsed: StudioParseResult<T>): T {
    if (parsed.ok) return parsed.value
    throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
  }

  callerOf(scope: ServiceScope): BookStudioCaller {
    return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  }

  async loaded(store: BookStore, scope: ServiceScope, bookId: string): Promise<LoadedStudio> {
    const detail = await store.detail(bookScopeOf(scope), bookId)
    if (!detail) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    const row = await store.studio(bookScopeOf(scope), bookId)
    return { detail, version: row?.version ?? 0, state: row?.state ?? emptyStudioState() }
  }

  draftIndex(state: StudioState, draftId: string): number {
    if (!isStudioDraftId(draftId)) throw new BookError('BOOK_DRAFT_NOT_FOUND', '制作任务不存在。')
    const index = state.drafts.findIndex((entry) => entry.id === draftId)
    if (index < 0) throw new BookError('BOOK_DRAFT_NOT_FOUND', '制作任务不存在。')
    return index
  }

  private mergedDraftState(loaded: LoadedStudio, next: StudioState, fresh: StudioState): StudioState {
    const drafts = [...fresh.drafts]
    for (const draft of next.drafts) {
      const previous = loaded.state.drafts.find((entry) => entry.id === draft.id)
      // JSONB 读回时键顺序会重排。只合入本次改动，防止覆盖同稿的并发更新或删除。
      if (isDeepStrictEqual(previous, draft)) continue
      const index = drafts.findIndex((entry) => entry.id === draft.id)
      if (!isDeepStrictEqual(drafts[index], previous)) {
        throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '制作任务已更新，请刷新后操作。')
      }
      if (index >= 0) drafts[index] = draft
      else drafts.push(draft)
    }
    return {
      ...fresh,
      drafts,
      updatedAt: next.updatedAt,
    }
  }

  async save(
    store: BookStore,
    scope: ServiceScope,
    loaded: LoadedStudio,
    state: StudioState,
    now: Date,
  ): Promise<LoadedStudio> {
    return this.saveChanges(store, scope, loaded, now, (current) =>
      current === loaded.state ? state : this.mergedDraftState(loaded, state, current),
    )
  }

  // 版本冲突时只在最新状态上重新合并数据，不重新发起模型调用或素材上传。
  async saveChanges(
    store: BookStore,
    scope: ServiceScope,
    loaded: LoadedStudio,
    now: Date,
    change: (state: StudioState) => StudioState,
  ): Promise<LoadedStudio & { written: boolean }> {
    let base = loaded
    let attempt = 0
    while (attempt < 8) {
      const next = change(base.state)
      if (next === base.state) return { ...base, written: false }
      const merged = { ...next, updatedAt: now.toISOString() }
      try {
        const version = await store.saveStudio(
          bookScopeOf(scope),
          loaded.detail.book.id,
          base.version,
          merged,
        )
        return { detail: loaded.detail, version, state: merged, written: true }
      } catch (error) {
        if (!(error instanceof BookError) || error.code !== 'BOOK_DRAFT_REVISION_CONFLICT') {
          throw error
        }
        attempt += 1
        const fresh = await store.studio(bookScopeOf(scope), loaded.detail.book.id)
        if (fresh === null) throw error
        base = { detail: loaded.detail, version: fresh.version, state: fresh.state }
      }
    }
    throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '制作任务已更新，请刷新后操作。')
  }

  async bookView(scope: ServiceScope, loaded: LoadedStudio): Promise<Record<string, unknown>> {
    return this.studioView.view(scope, loaded.detail, {
      version: loaded.version,
      state: loaded.state,
    })
  }

  async respond(scope: ServiceScope, loaded: LoadedStudio): Promise<AccessResult> {
    const book = await this.bookView(scope, loaded)
    return { status: 200, body: { status: 'ok', book } }
  }

  audit(scope: ServiceScope, action: string, bookId: string, detail?: Record<string, unknown>): void {
    this.guard.log('books.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      bookId,
      ...detail,
    })
  }

  requireBookId(bookId: string): void {
    if (isBookId(bookId)) return
    throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
  }

  async withScope<T extends AccessResult>(
    route: BookStudioRoute,
    action: string,
    writable: boolean,
    operation: (scope: ServiceScope) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    if (authorized.workbench !== 'cy') {
      this.guard.deny(
        action,
        'book_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
        },
        { code: 'BOOK_WORKBENCH_FORBIDDEN', message: '图书仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: ServiceScope = { ...authorized, workbench: 'cy' }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof BookError)) throw error
      const failure = bookFailureByCode[error.code]
      return this.guard.deny(
        action,
        'book_rule',
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          code: error.code,
        },
        { code: error.code, status: failure.status, message: error.message || failure.message },
      )
    }
  }
}
