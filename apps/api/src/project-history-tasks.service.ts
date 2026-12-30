import { Inject, Injectable } from '@nestjs/common'
import { BookDatabaseService } from './book-database.service.js'
import { EditApprovalDatabaseService } from './edit-approval-database.service.js'
import { EditApprovalBindingService } from './edit-approval-binding.service.js'
import { ProjectHistoryContextService, type ProjectHistoryRoute } from './project-history-context.service.js'
import { missingTask, taskChange } from './project-history-tasks.js'

@Injectable()
export class HistoryTasksService {
  constructor(
    @Inject(ProjectHistoryContextService) private readonly context: ProjectHistoryContextService,
    @Inject(BookDatabaseService) private readonly books: BookDatabaseService,
    @Inject(EditApprovalDatabaseService) private readonly edits: EditApprovalDatabaseService,
    @Inject(EditApprovalBindingService) private readonly bindings: EditApprovalBindingService,
  ) {}
  list(route: ProjectHistoryRoute) {
    return this.context.run(route, 'read_recent_tasks', false, async (scope) => {
      const edits = await (await this.edits.store()).recentEdits(scope)
      const books = await (await this.books.store()).recentBooks(scope)
      const tasks = [...edits, ...books]
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id.localeCompare(a.id))
        .slice(0, 20)
      return { status: 200, body: { status: 'ok', tasks } }
    })
  }
  change(route: ProjectHistoryRoute, kind: string, id: string, action: string, body: unknown) {
    return this.context.run(route, 'change_history_task', true, async (scope) => {
      const start = Date.now()
      const change = taskChange(scope, id, action, body)
      const updatedAt =
        kind === 'edit'
          ? await (
              await this.edits.store()
            ).changeEdit(change, (record) => this.bindings.validateReopen(scope, record))
          : kind === 'book'
            ? await (await this.books.store()).changeBook(change)
            : missingTask()
      await this.context.audit(scope, {
        action: 'history_task_' + action,
        resourceId: id,
        resourceType: kind,
        resultSummary: { version: change.version },
        durationMs: Date.now() - start,
      })
      return { status: 200, body: { status: 'ok', updatedAt } }
    })
  }
}
