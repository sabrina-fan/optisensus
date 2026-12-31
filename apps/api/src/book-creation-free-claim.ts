import { withActiveCreation } from './book-creation-stop.js'
import { creationSignal, stoppedRender } from './book-creation-control.js'
import { reserveDesign } from './books/creation-free-reservation.js'
import { BookError } from './books/errors.js'
import type { CreationRunRecord } from './books/creation-types.js'
import { bookScopeOf } from './book-http-support.js'
import type { CreationContext } from './book-creation-planner.js'
import { guardedCreationRuntime } from './book-creation-effects.js'

// 覆盖两次各 60 秒的模型等待和沙箱 360 秒硬超时，给对齐和上传留出余量。
const FREE_LEASE_MS = 900_000

export class FreeClaimLost extends BookError {
  constructor() {
    super('BOOK_CREATION_STATE_INVALID', '自由创作执行权已失效，请刷新原记录。')
  }
}

async function reserveFreeContext(ctx: CreationContext, run: CreationRunRecord) {
  if (Number(run.render?.leaseUntil) > Date.now()) {
    throw new BookError('BOOK_CREATION_STATE_INVALID', '自由创作正在执行，请稍后查看原单。')
  }
  const draft = ctx.loaded.state.drafts[ctx.runtime.draftIndex(ctx.loaded.state, run.draftId)]!
  if (!draft.audio) throw new BookError('BOOK_CREATION_CONFIRMATION_INVALID', '请先绑定配音。')
  const scope = bookScopeOf(ctx.scope)
  const history = await ctx.store.listRuns(scope, ctx.bookId, true)
  if (
    history.some(
      (other) =>
        other.id !== run.id &&
        other.draftId === run.draftId &&
        other.mode === 'free' &&
        other.status === 'awaiting-confirmation' &&
        other.render?.invocationId,
    )
  ) {
    throw new BookError('BOOK_CREATION_STATE_INVALID', '本稿件仍有模型调用待查，请在原记录中再次确认。')
  }
  const reservation =
    run.confirmation?.reservation ?? reserveDesign(run, history, draft.script, draft.audio.duration)
  return ctx.store.updateRun(scope, ctx.bookId, run.id, run.version, {
    confirmation: { ...run.confirmation, reservation },
    render: { ...run.render, stage: 'executing', leaseUntil: Date.now() + FREE_LEASE_MS },
  })
}

export async function withFreeClaim<T>(
  ctx: CreationContext,
  prior: CreationRunRecord,
  execute: (owner: CreationContext, run: CreationRunRecord) => Promise<T>,
) {
  const run = await reserveFreeContext(ctx, prior)
  const scope = bookScopeOf(ctx.scope)
  const check = async () => {
    const latest = await ctx.store.findRun(scope, ctx.bookId, run.id)
    if (latest?.version !== run.version || Number(latest.render?.leaseUntil) <= Date.now())
      throw new FreeClaimLost()
  }
  const runtime = guardedCreationRuntime(ctx.runtime, check)
  const store = Object.assign(Object.create(ctx.store) as typeof ctx.store, {
    saveStudio: async (...args: Parameters<typeof ctx.store.saveStudio>) => {
      await check()
      return ctx.store.saveStudio(...args)
    },
    createRun: async (...args: Parameters<typeof ctx.store.createRun>) => {
      await check()
      return ctx.store.createRun(...args)
    },
    updateRun: async (...args: Parameters<typeof ctx.store.updateRun>) => {
      await check()
      return ctx.store.updateRun(...args)
    },
    updateBatch: async (...args: Parameters<typeof ctx.store.updateBatch>) => {
      await check()
      return ctx.store.updateBatch(...args)
    },
  })
  try {
    return await withActiveCreation({ ...ctx, runtime }, run.draftId, run.id, async (guarded) => {
      try {
        return await execute({ ...ctx, runtime: guarded, store }, run)
      } catch (error) {
        if (creationSignal()?.aborted) {
          await store.updateRun(scope, ctx.bookId, run.id, run.version, {
            status: 'failed',
            errorCode: 'BOOK_CREATION_STOPPED',
            confirmation: {
              ...run.confirmation,
              confirmedByUserId: ctx.scope.userId,
              confirmedAt: new Date().toISOString(),
            },
            render: { ...stoppedRender(), attempts: prior.render?.attempts ?? [] },
          })
        }
        throw error
      }
    })
  } catch (error) {
    // 终态或待查已落库时，旧版本无法撤回该结果。
    await ctx.store
      .updateRun(scope, ctx.bookId, run.id, run.version, { render: prior.render })
      .catch(() => undefined)
    throw error
  }
}
