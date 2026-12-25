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
import {
  creationBatchPairOperation,
  creationCatalogOperation,
  creationConfirmOperation,
  creationCreateOperation,
  creationPlanOperation,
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
  private readonly runtime: BookStudioRuntime

  constructor(
    @Inject(WorkbenchAccessService) workbench: WorkbenchAccessService,
    @Inject(BookDatabaseService) database: BookDatabaseService,
    @Inject(BookStudioPlatformService) platform: BookStudioPlatformService,
    @Inject(BookStudioRenderer) renderer: BookStudioRenderer,
    @Inject(BookStudioViewService) studioView: BookStudioViewService,
  ) {
    this.runtime = new BookStudioRuntime(workbench, database, platform, renderer, studioView)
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
