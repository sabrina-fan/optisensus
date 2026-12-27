import { Inject, Injectable } from '@nestjs/common'
import { BookDatabaseService } from './book-database.service.js'
import type { BookHttpScope } from './book-http-support.js'
import type { StudioRow } from './book-store.js'
import { BookStudioPlatformService, type BookStudioCaller } from './book-studio-platform.service.js'
import type { BookDetailRecord } from './books/types.js'
import type { StudioDraft, StudioExport, StudioLayout, StudioState } from './books/studio.js'
import { bookDetailView, type BookStudioDetailView } from './books/views.js'
import { referenceViews } from './book-studio-ideas-references.js'

@Injectable()
export class BookStudioViewService {
  constructor(
    @Inject(BookDatabaseService) private readonly database: BookDatabaseService,
    @Inject(BookStudioPlatformService) private readonly platform: BookStudioPlatformService,
  ) {}

  private callerOf(scope: BookHttpScope): BookStudioCaller {
    return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  }

  private async hydrateDraft(caller: BookStudioCaller, draft: StudioDraft): Promise<Record<string, unknown>> {
    const layouts = await Promise.all(
      draft.layouts.map(async (layout: StudioLayout) => ({
        ...layout,
        previewUrl: await this.platform.previewUrl(caller, layout.previewVersionId),
      })),
    )
    const exports = await Promise.all(
      draft.exports.map(async (entry: StudioExport) => ({
        ...entry,
        playbackUrl: await this.platform.previewUrl(caller, entry.filmVersionId),
        srtUrl: await this.platform.previewUrl(caller, entry.srtVersionId),
        projectUrl: await this.platform.previewUrl(caller, entry.zipVersionId),
      })),
    )
    return { ...draft, layouts, exports }
  }

  private async studioView(caller: BookStudioCaller, state: StudioState): Promise<BookStudioDetailView> {
    const drafts = await Promise.all(state.drafts.map((draft) => this.hydrateDraft(caller, draft)))
    return { references: referenceViews(state), ideas: state.ideas, drafts, activeDraft: state.activeDraft }
  }

  async view(
    scope: BookHttpScope,
    detail: BookDetailRecord,
    row?: StudioRow | null,
  ): Promise<Record<string, unknown>> {
    let studioRow = row
    if (studioRow === undefined) {
      const store = await this.database.store()
      studioRow = await store.studio(
        {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: scope.workbench,
        },
        detail.book.id,
      )
    }
    if (studioRow === null || studioRow === undefined) {
      return bookDetailView(detail, new Date(), { ideas: [], drafts: [], activeDraft: null })
    }
    const caller = this.callerOf(scope)
    const view = await this.studioView(caller, studioRow.state)
    return bookDetailView(detail, new Date(), view)
  }
}
