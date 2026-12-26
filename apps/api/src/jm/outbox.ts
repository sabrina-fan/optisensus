import type { JmHoldOutboxRecord } from './types.js'
import { callerOf, type JmScopeContext, type JmOperationDeps } from './ops-shared.js'

type OutboxDrainDeps = Pick<JmOperationDeps, 'platform' | 'store' | 'now'>

function fenceOf(
  entry: JmHoldOutboxRecord,
): { readonly owner: string; readonly token: string | null } | undefined {
  if (entry.leaseOwner === null) return undefined
  return { owner: entry.leaseOwner, token: entry.leaseToken }
}

function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}

export async function drainOutboxEntry(
  deps: OutboxDrainDeps,
  context: JmScopeContext,
  entry: JmHoldOutboxRecord,
): Promise<'done' | 'pending'> {
  const fence = fenceOf(entry)
  try {
    await deps.platform.releaseHold(callerOf(context), entry.platformVersionId, entry.holderId)
    const changed = await deps.store.markOutboxDone(
      entry.id,
      deps.now(),
      fence === undefined ? undefined : { fence },
    )
    return changed === false ? 'pending' : 'done'
  } catch (error) {
    const code = errorCodeOf(error)
    await deps.store
      .markOutboxAttempt(entry.id, deps.now(), {
        ...(code === undefined ? {} : { errorCode: code }),
        ...(fence === undefined ? {} : { fence }),
      })
      .catch(() => undefined)
    return 'pending'
  }
}

export async function drainOutbox(deps: OutboxDrainDeps, context: JmScopeContext): Promise<void> {
  const pending = await deps.store.pendingOutbox(context.scope)
  for (const entry of pending) await drainOutboxEntry(deps, context, entry)
}
