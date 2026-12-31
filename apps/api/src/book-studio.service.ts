import { creationStopOperation } from './book-creation-stop.js'
import { creationBatchListOperation, creationBatchCancelOperation } from './book-creation-batch-queue.js'
import { LibraryDatabaseService } from './library-database.service.js'
import { BundleService } from './bundle.service.js'
import { BookAssetGateway } from './book-asset-gateway.js'
import { ModelSelectionService } from './model-selection.service.js'
import { AccessDatabaseService } from './access-database.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { TemplateDatabaseService } from './template-database.service.js'
import { GalleryDatabaseService } from './gallery-database.service.js'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { BookDatabaseService } from './book-database.service.js'
import { BookStudioPlatformService } from './book-studio-platform.service.js'
import { BookStudioRenderer } from './book-studio-renderer.js'
import { BookStudioRuntime } from './book-studio-runtime.js'
import { BookStudioViewService } from './book-studio-view.service.js'
import {
  approveDraftOperation,
  finalizeDraftOperation,
  generateLayoutsOperation,
  lockDraftOperation,
  oneClickDraftOperation,
} from './book-studio-production-operations.js'
import { generateIdeasOperation, selectIdeaOperation } from './book-studio-ideas-operations.js'
import { registerReferenceOperation } from './book-studio-manual-reference.js'
import {
  creationBatchPairOperation,
  creationCatalogOperation,
  creationConfirmOperation,
  creationRemoveOperation,
  creationCreateOperation,
  creationPlanOperation,
  creationSoundCatalogRefreshOperation,
} from './book-creation-operations.js'
import {
  creationBatchGetOperation,
  creationBatchOperation,
  creationBatchRetryOperation,
  creationBatchStatusOperation,
} from './book-creation-batch-operations.js'
import { updateDraftOperation, uploadAudioOperation } from './book-studio-draft-operations.js'
import type { BookStudioAudioPayload, BookStudioRoute } from './book-studio-runtime.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type { BookStudioAudioPayload, BookStudioRoute } from './book-studio-runtime.js'

@Injectable()
export class BookStudioService {
  @Inject(WorkbenchAccessService) private readonly workbench!: WorkbenchAccessService
  @Inject(BookDatabaseService) private readonly database!: BookDatabaseService
  @Inject(BookStudioPlatformService) private readonly platform!: BookStudioPlatformService
  @Inject(BookAssetGateway) private readonly bookAssets!: BookAssetGateway
  @Inject(BookStudioRenderer) private readonly renderer!: BookStudioRenderer
  @Inject(ReferencePlatformService) private readonly media!: ReferencePlatformService
  @Inject(PlatformGatewayService) private readonly gateway!: PlatformGatewayService
  @Inject(AssetDatabaseService) private readonly assets!: AssetDatabaseService
  @Inject(TemplateDatabaseService) private readonly templates!: TemplateDatabaseService
  @Inject(BundleService) private readonly bundles!: BundleService
  @Inject(LibraryDatabaseService) private readonly library!: LibraryDatabaseService
  @Inject(GalleryDatabaseService) private readonly gallery!: GalleryDatabaseService
  @Inject(BookStudioViewService) private readonly studioView!: BookStudioViewService
  @Inject(ModelSelectionService) private readonly selections!: ModelSelectionService
  @Inject(AccessDatabaseService) private readonly access!: AccessDatabaseService

  private get runtime() {
    return new BookStudioRuntime({
      workbench: this.workbench,
      database: this.database,
      platform: this.platform,
      renderer: this.renderer,
      bookAssets: this.bookAssets,
      referenceMedia: this.media,
      gateway: this.gateway,
      assets: this.assets,
      library: this.library,
      gallery: this.gallery,
      bundles: this.bundles,
      templates: this.templates,
      studioView: this.studioView,
      access: this.access,
      selections: this.selections,
    })
  }

  async registerReference(route: BookStudioRoute, bookId: string, body: unknown): Promise<AccessResult> {
    return registerReferenceOperation(this.runtime, route, bookId, body)
  }

  async generateIdeas(route: BookStudioRoute, bookId: string, body: unknown): Promise<AccessResult> {
    return generateIdeasOperation(this.runtime, route, bookId, body)
  }

  async selectIdea(
    route: BookStudioRoute,
    bookId: string,
    ideaId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return selectIdeaOperation(this.runtime, route, bookId, ideaId, body)
  }

  async updateDraft(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return updateDraftOperation(this.runtime, route, bookId, draftId, body)
  }

  async uploadAudio(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    payload: BookStudioAudioPayload,
  ): Promise<AccessResult> {
    return uploadAudioOperation(this.runtime, route, bookId, draftId, payload)
  }

  async lockDraft(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return lockDraftOperation(this.runtime, route, bookId, draftId, body)
  }

  async generateLayouts(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return generateLayoutsOperation(this.runtime, route, bookId, draftId, body)
  }

  async approveDraft(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return approveDraftOperation(this.runtime, route, bookId, draftId, body)
  }

  async finalizeDraft(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return finalizeDraftOperation(this.runtime, route, bookId, draftId, body)
  }

  async oneClickDraft(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return oneClickDraftOperation(this.runtime, route, bookId, draftId, body)
  }

  async creationCatalog(route: BookStudioRoute, bookId: string): Promise<AccessResult> {
    return creationCatalogOperation(this.runtime, route, bookId)
  }

  async creationSoundCatalogRefresh(route: BookStudioRoute, bookId: string): Promise<AccessResult> {
    return creationSoundCatalogRefreshOperation(this.runtime, route, bookId)
  }

  async creationPlan(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationPlanOperation(this.runtime, route, bookId, draftId, body)
  }

  async creationCreate(
    route: BookStudioRoute,
    bookId: string,
    draftId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationCreateOperation(this.runtime, route, bookId, draftId, body)
  }

  async creationStop(
    route: BookStudioRoute,
    bookId: string,
    runId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationStopOperation(this.runtime, route, bookId, runId, body)
  }

  async creationRemove(
    route: BookStudioRoute,
    bookId: string,
    runId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationRemoveOperation(this.runtime, route, bookId, runId, body)
  }

  async creationConfirm(
    route: BookStudioRoute,
    bookId: string,
    runId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationConfirmOperation(this.runtime, route, bookId, runId, body)
  }

  async creationBatch(route: BookStudioRoute, bookId: string, body: unknown): Promise<AccessResult> {
    return creationBatchOperation(this.runtime, route, bookId, body)
  }

  async creationBatchList(route: BookStudioRoute, bookId: string): Promise<AccessResult> {
    return creationBatchListOperation(this.runtime, route, bookId)
  }

  async creationBatchCancel(
    route: BookStudioRoute,
    bookId: string,
    batchId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationBatchCancelOperation(this.runtime, route, bookId, batchId, body)
  }

  async creationBatchGet(route: BookStudioRoute, bookId: string, batchId: string): Promise<AccessResult> {
    return creationBatchGetOperation(this.runtime, route, bookId, batchId)
  }

  async creationBatchRetry(
    route: BookStudioRoute,
    bookId: string,
    batchId: string,
    body: unknown,
  ): Promise<AccessResult> {
    return creationBatchRetryOperation(this.runtime, route, bookId, batchId, body)
  }

  async creationBatchStatus(route: BookStudioRoute, bookId: string): Promise<AccessResult> {
    return creationBatchStatusOperation(this.runtime, route, bookId)
  }

  async creationBatchPair(route: BookStudioRoute, bookId: string, body: unknown): Promise<AccessResult> {
    return creationBatchPairOperation(this.runtime, route, bookId, body)
  }
}
