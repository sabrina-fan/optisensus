import { randomUUID } from 'node:crypto'
import type { AssetStore } from '../asset-store.js'
import { CanvasError } from '../canvas/index.js'
import { assistantFail } from '../canvas-assistant/errors.js'
import { drainCanvasReleasesBestEffort, type CanvasReleaseOutbox } from '../canvas-resource-release.js'
import type { PlatformAssetsGateway } from '../platform-assets-gateway.js'
import type { AssistantScope } from '../canvas-assistant/types.js'

export type AssistantReference = {
  kind: 'project' | 'personal'
  referenceId: string
  state: 'active' | 'released'
  holderId: string
  versionId: string | null
  generation?: number
  target?: string
}

export type AssistantStorage = {
  assetStore: AssetStore
  referenceHolder(id: string, generation: number): string
  platform: Pick<PlatformAssetsGateway, 'acquireHold' | 'releaseHold'>
  scope: AssistantScope
  caller: { ownerNamespace: string; actorId: string }
  reauthorize(): Promise<void>
}

type Hold = Pick<AssistantReference, 'kind' | 'referenceId'> & {
  holderId: string
  outboxId: string
  owner: string
  token: string
}

export type PreparedResources = {
  plan: AssistantReference[]
  reservations: Hold[]
}

type Provisional = CanvasReleaseOutbox & { owner: string; token: string }
const leaseMs = 120_000

function candidate(ref: AssistantReference, owner: string, storage: AssistantStorage): Hold {
  const { kind, referenceId } = ref
  const holderId =
    kind === 'personal'
      ? storage.referenceHolder(referenceId, Number(ref.generation) + 1)
      : `ref:${referenceId}:restore:${randomUUID().slice(0, 8)}`
  return { kind, referenceId, holderId, outboxId: 'out_' + randomUUID(), owner, token: randomUUID() }
}

function releaseRow(storage: AssistantStorage, row: Provisional, id = row.outboxId) {
  return {
    id,
    workspaceId: storage.scope.workspaceId,
    ownerNamespace: storage.scope.ownerNamespace,
    platformVersionId: row.platformVersionId,
    holderId: row.holderId,
    operation: 'release' as const,
  }
}

async function acquire(storage: AssistantStorage, row: Provisional) {
  const { assetStore, platform, caller } = storage
  const { owner, token, holderId, platformVersionId, outboxId } = row
  await assetStore.enqueueReleaseOutbox(releaseRow(storage, row), {
    owner,
    token,
    expiresAt: new Date(Date.now() + leaseMs),
  })
  try {
    await platform.acquireHold(caller, platformVersionId, holderId)
  } finally {
    // A worker might already have closed the outbox before this hold landed.
    // Ensure compensation remains durable even for an ambiguous storage response.
    const now = new Date()
    const valid = await assetStore
      .renewOutboxLease(outboxId, owner, now, new Date(now.getTime() + leaseMs), token)
      .catch(() => false)
    if (!valid) await replaceLostLease(storage, row)
  }
}

async function replaceLostLease(storage: AssistantStorage, row: Provisional): Promise<never> {
  const retry = releaseRow(storage, row, 'out_' + randomUUID())
  try {
    await storage.assetStore.enqueueReleaseOutbox(retry)
    await drainCanvasReleasesBestEffort(storage, {
      projectOutbox: [{ ...row, outboxId: retry.id }],
      personalOutbox: [],
    })
  } catch {
    // Commit has not started. Only this invocation knows the candidate holder.
    await storage.platform
      .releaseHold(storage.caller, row.platformVersionId, row.holderId)
      .catch(() => undefined)
  }
  return assistantFail('ASSISTANT_CHANGE_STALE', '素材持有预占已失效')
}

async function compensate(storage: AssistantStorage, rows: Provisional[]) {
  for (const row of rows) {
    await storage.assetStore.releaseOutboxLease(row.outboxId, row.owner, row.token).catch(() => undefined)
  }
  // The same exact holder check also covers loss of a successful commit response.
  await drainCanvasReleasesBestEffort(storage, { projectOutbox: rows, personalOutbox: [] })
}

// Never wait for platform storage under a grant, canvas, or personal workspace lock.
export async function withAssistantHolds<T>(
  open: (() => Promise<AssistantStorage>) | undefined,
  plan: AssistantReference[],
  commit: (prepared: PreparedResources) => Promise<T>,
): Promise<T> {
  if (!open) throw new CanvasError('INVALID_CANVAS_INPUT', '恢复画布引用需要持有服务')
  const storage = await open()
  const owner = 'canvas-assistant:' + randomUUID()
  const reservations: Hold[] = []
  const provisional: Provisional[] = []
  try {
    for (const ref of plan) {
      if (ref.state !== 'released') continue
      const hold = candidate(ref, owner, storage)
      reservations.push(hold)
      if (ref.versionId === null) continue
      const row = { ...hold, platformVersionId: ref.versionId }
      provisional.push(row)
      await acquire(storage, row)
    }
    await storage.reauthorize()
    return await commit({ plan, reservations })
  } catch (error) {
    await compensate(storage, provisional).catch(() => undefined)
    throw error
  }
}
