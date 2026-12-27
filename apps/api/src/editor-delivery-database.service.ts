import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import { AccessError } from './access-policy.js'
import { BookDatabaseService } from './book-database.service.js'
import type { StudioDraft } from './books/studio.js'
import type { BookStore } from './book-store.js'
import { EditorDeliveryError } from './editor-delivery/errors.js'
import type { BookHandoffMetadata } from './editor-delivery/types.js'
import { connectEditorDeliveryStore, type EditorDeliveryStore } from './editor-delivery-store.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class EditorDeliveryDatabaseService implements OnModuleDestroy {
  private storePromise: Promise<EditorDeliveryStore> | undefined

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(BookDatabaseService) private readonly books: BookDatabaseService,
  ) {}

  async bookSource(
    scope: { workspaceId: string; ownerNamespace: string },
    bookId: string,
  ): Promise<{ book: BookHandoffMetadata; drafts: StudioDraft[] } | null> {
    let store: BookStore
    try {
      store = await this.books.store()
    } catch (error) {
      if (error instanceof AccessError && error.code === 'BOOKS_NOT_CONFIGURED') {
        throw new EditorDeliveryError('DELIVERY_DATABASE_NOT_CONFIGURED')
      }
      throw error
    }
    const owner = {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'cy' as const,
    }
    const detail = await store.detail(owner, bookId)
    if (!detail) return null
    const studio = await store.studio(owner, bookId)
    return {
      drafts: studio?.state.drafts ?? [],
      book: {
        bookId: detail.book.id,
        title: detail.book.title,
        version: detail.book.version,
        pageCount: detail.book.pageCount,
        coverPage: detail.book.coverPage,
      },
    }
  }

  async store(): Promise<EditorDeliveryStore> {
    const { projectUrl } = this.identity.accessDatabaseUrls()
    if (!projectUrl) {
      throw new EditorDeliveryError('DELIVERY_DATABASE_NOT_CONFIGURED')
    }
    if (!this.storePromise) {
      this.storePromise = connectEditorDeliveryStore(projectUrl).catch((error: unknown) => {
        this.storePromise = undefined
        throw error
      })
    }
    return this.storePromise
  }

  async onModuleDestroy(): Promise<void> {
    const pending = this.storePromise
    this.storePromise = undefined
    if (!pending) return
    try {
      await (await pending).disconnect()
    } catch {
      // 初始化失败时连接尚未建立。
    }
  }
}
