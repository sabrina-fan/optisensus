import { keepMediaLease } from './task-media-lease.js'
import type { JmHoldOutboxRecord } from './types.js'
import { callerOf, type JmScopeContext, type JmOperationDeps } from './ops-shared.js'

type OutboxDrainDeps = Pick<JmOperationDeps, 'platform' | 'store' | 'now'>

function mediaTaskId(holderId: string) {
  return /^jm-task:([^:]+):(?:person|voice)$/u.exec(holderId)?.[1]
}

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

async function prepareRelease(deps: OutboxDrainDeps, entry: JmHoldOutboxRecord) {
  const taskId = mediaTaskId(entry.holderId)
  if (!taskId) return { release: true, fence: fenceOf(entry), stop: undefined }
  const claim = await deps.store.reserveTaskMediaRelease(taskId, entry).catch(() => null)
  if (!claim) return null
  const { owner, token, release } = claim
  const stop = keepMediaLease((expiresAt) =>
    deps.store.renewOutboxLease(entry.id, owner, new Date(), expiresAt, token),
  )
  return { release, fence: { owner, token }, stop }
}

export async function drainOutboxEntry(
  deps: OutboxDrainDeps,
  context: JmScopeContext,
  entry: JmHoldOutboxRecord,
): Promise<'done' | 'pending'> {
  const reservation = await prepareRelease(deps, entry)
  if (!reservation) return 'pending'
  const { fence, release, stop } = reservation
  try {
    if (release) {
      await deps.platform.releaseHold(callerOf(context), entry.platformVersionId, entry.holderId)
    }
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
  } finally {
    stop?.()
  }
}

export async function drainOutbox(
  deps: OutboxDrainDeps,
  context: JmScopeContext,
  ids?: ReadonlySet<string>,
): Promise<void> {
  const pending = await deps.store.pendingOutbox(context.scope)
  for (const entry of pending) {
    // 带看取景仅由原单或 Worker 按重试期限领取，不能用其他任务的无租约快照释放。
    if (entry.holderId.startsWith('jm-portrait:')) continue
    if (ids && !ids.has(entry.id)) continue
    // 同步扫描只拿到可重新领取的快照，不能沿用上一个 Worker 的过期令牌。
    const snapshot = mediaTaskId(entry.holderId) ? { ...entry, leaseOwner: null, leaseToken: null } : entry
    await drainOutboxEntry(deps, context, snapshot)
  }
}
