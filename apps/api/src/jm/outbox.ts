import type { JmHoldOutboxRecord } from './types.js'
import { callerOf, type JmScopeContext, type JmOperationDeps } from './ops-shared.js'

type OutboxDrainDeps = Pick<JmOperationDeps, 'platform' | 'store' | 'now'>

export async function drainOutboxEntry(
  deps: OutboxDrainDeps,
  context: JmScopeContext,
  entry: JmHoldOutboxRecord,
): Promise<'done' | 'pending'> {
  try {
    await deps.platform.releaseHold(callerOf(context), entry.platformVersionId, entry.holderId)
    await deps.store.markOutboxDone(entry.id, deps.now())
    return 'done'
  } catch {
    await deps.store.markOutboxAttempt(entry.id, deps.now()).catch(() => undefined)
    return 'pending'
  }
}

export async function drainOutbox(deps: OutboxDrainDeps, context: JmScopeContext): Promise<void> {
  const pending = await deps.store.pendingOutbox(context.scope)
  for (const entry of pending) await drainOutboxEntry(deps, context, entry)
}
