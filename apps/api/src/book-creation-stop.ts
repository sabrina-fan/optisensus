import { current, type Execution } from './book-creation-control.js'
import type { AccessResult } from './access-policy.js'
import type { BookStudioRoute, BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'
import { BookError } from './books/errors.js'
import { guardedCreationRuntime } from './book-creation-effects.js'

const active = new Map<string, Execution>()
function owner(scope: ServiceScope, bookId: string) {
  return JSON.stringify([scope.ownerNamespace, scope.workspaceId, scope.workbench, bookId])
}

export function activeCreations(scope: ServiceScope, bookId: string) {
  return [...active.values()]
    .filter((job) => job.owner === owner(scope, bookId) && !job.committing)
    .map(({ runId, draftId, controller }) => ({
      runId,
      draftId,
      status: controller.signal.aborted ? 'stopping' : 'running',
    }))
}

export async function withActiveCreation<T>(
  ctx: { runtime: BookStudioRuntime; scope: ServiceScope; bookId: string },
  draftId: string,
  runId: string,
  work: (runtime: BookStudioRuntime) => Promise<T>,
) {
  if (active.has(runId)) throw new BookError('BOOK_CREATION_STATE_INVALID', '创作正在执行。')
  const job: Execution = {
    receipts: [],
    uncommitted: new Map(),
    owner: owner(ctx.scope, ctx.bookId),
    runId,
    draftId,
    controller: new AbortController(),
    committing: false,
  }
  active.set(runId, job)
  try {
    return await current.run(job, () => work(guardedCreationRuntime(ctx.runtime)))
  } catch (error) {
    throw job.controller.signal.aborted ? job.controller.signal.reason : error
  } finally {
    if (job.controller.signal.aborted) {
      for (const release of job.uncommitted.values()) {
        try {
          await release()
        } catch {
          ctx.runtime.audit(ctx.scope, 'book_creation_release_failed', ctx.bookId, { runId })
        }
      }
    }
    active.delete(runId)
  }
}

export function creationStopOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  runId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_stop', true, async (scope) => {
    runtime.requireBookId(bookId)
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)
      throw new BookError('INVALID_BOOK_INPUT', '停止出片无需额外参数。')
    const job = active.get(runId)
    if (!job || job.owner !== owner(scope, bookId) || job.committing)
      throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '未找到本节点正在执行的创作。')
    const requested = !job.controller.signal.aborted
    if (requested) {
      job.controller.abort(new BookError('BOOK_CREATION_STOPPED', '已停止自动出片，原素材已保留。'))
      runtime.audit(scope, 'book_creation_stop', bookId, { runId, draftId: job.draftId })
    }
    return { status: 202, body: { status: 'ok', stage: 'stopping', runId, requested } }
  })
}
