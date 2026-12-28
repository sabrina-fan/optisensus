import { randomUUID } from 'node:crypto'
import type { AssetStore } from '../asset-store.js'
import { CanvasError } from '../canvas/index.js'
import { assistantFail } from '../canvas-assistant/errors.js'
import {
  acquireReservedHold,
  compensateReservations,
  reserveCanvasHold,
  type CanvasReservation,
} from '../canvas-hold-reservations.js'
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

function candidate(ref: AssistantReference, owner: string, storage: AssistantStorage): Hold {
  const { kind, referenceId } = ref
  const holderId =
    kind === 'personal'
      ? storage.referenceHolder(referenceId, Number(ref.generation) + 1)
      : `ref:${referenceId}:restore:${randomUUID().slice(0, 8)}`
  return { kind, referenceId, holderId, outboxId: 'out_' + randomUUID(), owner, token: randomUUID() }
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
  const provisional: CanvasReservation[] = []
  try {
    for (const ref of plan) {
      if (ref.state !== 'released') continue
      const hold = candidate(ref, owner, storage)
      reservations.push(hold)
      if (ref.versionId === null) continue
      const row = { ...hold, platformVersionId: ref.versionId }
      provisional.push(row)
      await reserveCanvasHold(storage, row)
      await acquireReservedHold(
        storage,
        row,
        () => storage.platform.acquireHold(storage.caller, row.platformVersionId, row.holderId),
        () => assistantFail('ASSISTANT_CHANGE_STALE', '素材持有预占已失效'),
      )
    }
    await storage.reauthorize()
    return await commit({ plan, reservations })
  } catch (error) {
    await compensateReservations(storage, provisional).catch(() => undefined)
    throw error
  }
}
