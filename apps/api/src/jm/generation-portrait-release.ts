import { randomUUID } from 'node:crypto'
import type { JmTaskGenerationTx } from '../jm-store-generation-types.ts'
import { portraitHold } from './generation-portrait.ts'
import { isGenerationActive, type JmGenerationRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { drainOutboxEntry } from './outbox.ts'
import { keepMediaLease, mediaLeaseExpiry } from './task-media-lease.ts'

// Called only on an active -> terminal transition under the generation lock.
export async function queuePortraitRelease(tx: JmTaskGenerationTx, record: JmGenerationRecord, now: Date) {
  if (isGenerationActive(record.status)) return
  const hold = portraitHold(record)
  if (hold) await tx.enqueuePortraitRelease(hold, now)
}

// A committed release may also be claimed by the regular JM worker. Respect its
// backoff and lease fence even for an explicit replay or a concurrent refresh.
export async function drainPortraitRelease(
  deps: JmOperationDeps,
  context: JmProjectContext,
  record: Pick<JmGenerationRecord, 'references' | 'attemptId'>,
) {
  const hold = portraitHold(record)
  if (!hold) return
  const owner = 'jm-portrait:' + randomUUID()
  const entry = await deps.store.claimOutboxLease(hold.id, owner, deps.now(), mediaLeaseExpiry())
  if (!entry) return
  if (
    entry.workspaceId !== context.scope.workspaceId ||
    entry.ownerNamespace !== context.scope.ownerNamespace ||
    entry.workbench !== context.scope.workbench ||
    entry.holderId !== hold.holderId ||
    entry.platformVersionId !== hold.platformVersionId
  )
    throw new Error('带看人物持有释放记录不匹配')
  const stop = keepMediaLease((expiresAt) =>
    deps.store.renewOutboxLease(entry.id, owner, deps.now(), expiresAt, entry.leaseToken),
  )
  try {
    return await drainOutboxEntry(deps, context, entry)
  } finally {
    stop()
  }
}
