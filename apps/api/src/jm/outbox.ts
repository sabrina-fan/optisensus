import type { JmHoldOutboxRecord } from './types.js'
import { callerOf, type JmScopeContext, type JmOperationDeps } from './ops-shared.js'

async function drainEntry(
  deps: JmOperationDeps,
  context: JmScopeContext,
  entry: JmHoldOutboxRecord,
): Promise<void> {
  try {
    await deps.platform.releaseHold(callerOf(context), entry.platformVersionId, entry.holderId)
    await deps.store.markOutboxDone(entry.id, deps.now())
  } catch {
    await deps.store.markOutboxAttempt(entry.id, deps.now()).catch(() => undefined)
  }
}

export async function drainOutbox(deps: JmOperationDeps, context: JmScopeContext): Promise<void> {
  const pending = await deps.store.pendingOutbox(context.scope)
  for (const entry of pending) await drainEntry(deps, context, entry)
}
